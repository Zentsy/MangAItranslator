import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type * as BatchQueueModule from "../batchQueueService";
import type * as TranslationErrorsModule from "../translationErrors";
import type * as ImagePipelineModule from "../imagePipelineService";
import type { BatchPageItemState, BatchRunSnapshot } from "../../types/batch";

// Resolve extensionless relative TS imports seamlessly under Node 24 --experimental-strip-types
// while preserving strict `tsc --noEmit` compatibility without modifying tsconfig.json.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL
    ) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const batchQueue = (await import("../batchQueueService")) as typeof BatchQueueModule;
const translationErrors = (await import("../translationErrors")) as typeof TranslationErrorsModule;
const imagePipeline = (await import("../imagePipelineService")) as typeof ImagePipelineModule;

const { BatchQueueEngine, resolveTargetPages, getProviderRateProfile, estimateBatchRun } =
  batchQueue;
const { TranslationServiceError, parseRetryAfterMs, parseDurationStringMs, classifyUnknownTranslationError } =
  translationErrors;
const { computeWebtoonSlices, normalizeLocalFsPath } = imagePipeline;

const delay = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new TranslationServiceError("ABORTED", "Aborted"));
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(new TranslationServiceError("ABORTED", "Aborted"));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });

const makePages = (count: number, completedIndices: Set<number> = new Set()) =>
  Array.from({ length: count }, (_, idx) => ({
    id: `page-${idx}`,
    name: `page_${String(idx + 1).padStart(3, "0")}.jpg`,
    status: (completedIndices.has(idx) ? "completed" : "pending") as "pending" | "completed",
  }));

const makeQueuedItems = (count: number): BatchPageItemState[] =>
  Array.from({ length: count }, (_, idx) => ({
    pageId: `page-${idx}`,
    pageIndex: idx,
    pageName: `page_${String(idx + 1).padStart(3, "0")}.jpg`,
    status: "queued",
    attempts: 0,
  }));

test("1. 120-Page ULTRA Stress Test (concurrency cap, zero dupes/losses, bounded memory payload)", async () => {
  const PAGE_COUNT = 120;
  const MAX_CONCURRENCY = 4;

  let activeInFlight = 0;
  let maxObservedInFlight = 0;
  const livePreparedPayloads = new Set<string>();
  let maxLivePreparedPayloads = 0;
  const checkpointedIds: string[] = [];
  const snapshots: BatchRunSnapshot[] = [];

  const engine = new BatchQueueEngine<{ marker: string }, { text: string }>(
    {
      projectId: "proj-stress-120",
      mode: "ultra",
      items: makeQueuedItems(PAGE_COUNT),
      targetConcurrency: MAX_CONCURRENCY,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId, pageIndex, signal) => {
        activeInFlight += 1;
        maxObservedInFlight = Math.max(maxObservedInFlight, activeInFlight);
        livePreparedPayloads.add(pageId);
        maxLivePreparedPayloads = Math.max(maxLivePreparedPayloads, livePreparedPayloads.size);
        await delay((pageIndex % 5) + 1, signal);
        return { marker: `BASE64_PAYLOAD_${pageId}` };
      },
      translatePage: async (pageId, pageIndex, prepared, _ancestorContext, signal) => {
        assert.equal(prepared.marker, `BASE64_PAYLOAD_${pageId}`);
        try {
          await delay(((pageIndex * 7) % 9) + 1, signal);
          return { text: `Traduzido ${pageIndex}` };
        } finally {
          livePreparedPayloads.delete(pageId);
        }
      },
      checkpointPage: async (pageId, _pageIndex, _result) => {
        // Payload must already be released before checkpointing completes!
        assert.equal(livePreparedPayloads.has(pageId), false);
        checkpointedIds.push(pageId);
        activeInFlight -= 1;
        return { blocksCount: 3 };
      },
      getAncestorContext: () => null,
    }
  );

  engine.subscribe((snap) => snapshots.push(snap));

  const finalSnapshot = await engine.start();

  assert.equal(finalSnapshot.status, "completed");
  assert.equal(finalSnapshot.completedCount, PAGE_COUNT);
  assert.equal(finalSnapshot.failedCount, 0);
  assert.equal(finalSnapshot.queuedCount, 0);
  assert.equal(finalSnapshot.activeWorkers, 0);

  assert.ok(
    maxObservedInFlight <= MAX_CONCURRENCY,
    `Expected maxObservedInFlight <= ${MAX_CONCURRENCY}, got ${maxObservedInFlight}`
  );
  assert.ok(
    maxObservedInFlight >= 2,
    `Expected genuine concurrency in ULTRA mode, got ${maxObservedInFlight}`
  );
  assert.ok(
    maxLivePreparedPayloads <= MAX_CONCURRENCY,
    `Expected maxLivePreparedPayloads <= ${MAX_CONCURRENCY}, got ${maxLivePreparedPayloads}`
  );
  assert.equal(livePreparedPayloads.size, 0);

  assert.equal(checkpointedIds.length, PAGE_COUNT);
  assert.equal(new Set(checkpointedIds).size, PAGE_COUNT);

  // Verify no snapshot item retained prepared payload data
  for (const item of finalSnapshot.items) {
    assert.equal("prepared" in item, false);
  }
  assert.ok(snapshots.length > 0);
});

test("2. 429 Thundering Herd + AIMD + Shared Global Cooldown + Additive Recovery", async () => {
  const PAGE_COUNT = 60;
  const injected429Pages = new Set([10, 11, 12]);
  const failedOnce = new Set<number>();

  let currentCooldownUntil: number | null = null;
  let dispatchedBeforeCooldownViolation = false;
  const observedConcurrencies: number[] = [];
  let maxRecoveredAfterDrop = 1;
  let sawDropToOne = false;

  const engine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-429-aimd",
      mode: "ultra",
      items: makeQueuedItems(PAGE_COUNT),
      targetConcurrency: 4,
      minIntervalMs: 0,
      baseBackoffMs: 10,
      recoveryThreshold: 6,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex, _prepared, _ancestor, signal) => {
        const dispatchTime = Date.now();
        if (currentCooldownUntil !== null && dispatchTime + 5 < currentCooldownUntil) {
          dispatchedBeforeCooldownViolation = true;
        }

        // Keep pages 10/11/12 aligned in flight so they produce a real thundering herd of 429s
        if (injected429Pages.has(pageIndex) && !failedOnce.has(pageIndex)) {
          failedOnce.add(pageIndex);
          await delay(pageIndex === 10 ? 2 : pageIndex === 11 ? 4 : 6, signal);
          throw new TranslationServiceError("RATE_LIMIT", "HTTP 429 Too Many Requests", {
            httpStatus: 429,
            retryAfterMs: 120,
          });
        }

        await delay(5, signal);
        return `ok-${pageIndex}`;
      },
      checkpointPage: async () => ({ blocksCount: 2 }),
      getAncestorContext: () => null,
      random: () => 0,
    }
  );

  engine.subscribe((snap) => {
    observedConcurrencies.push(snap.currentConcurrency);
    if (snap.cooldownUntil !== null) {
      currentCooldownUntil = snap.cooldownUntil;
    } else if (snap.status === "running") {
      currentCooldownUntil = null;
    }
    if (snap.currentConcurrency === 1) {
      sawDropToOne = true;
    }
    if (sawDropToOne && snap.currentConcurrency > maxRecoveredAfterDrop) {
      maxRecoveredAfterDrop = snap.currentConcurrency;
    }
  });

  const finalSnapshot = await engine.start();

  assert.equal(finalSnapshot.status, "completed");
  assert.equal(finalSnapshot.completedCount, PAGE_COUNT);
  assert.equal(finalSnapshot.failedCount, 0);
  assert.equal(
    dispatchedBeforeCooldownViolation,
    false,
    "No worker may dispatch before shared cooldownUntil expires"
  );

  // Confirm multiplicative decrease sequence 4 -> 2 -> 1 happened
  assert.ok(observedConcurrencies.includes(4), "Should start at concurrency 4");
  assert.ok(observedConcurrencies.includes(2), "Should drop multiplicatively to 2");
  assert.ok(observedConcurrencies.includes(1), "Should drop multiplicatively to 1");

  // Confirm additive recovery climbed back up after consecutive clean successes
  assert.ok(
    maxRecoveredAfterDrop >= 3,
    `Expected concurrency to recover additively after clean streaks, maxRecovered=${maxRecoveredAfterDrop}`
  );
  assert.equal(finalSnapshot.currentConcurrency, 4);
});

test("3. Fatal Circuit Breaker stops immediately on AUTH_INVALID and USAGE_LIMIT_EXCEEDED", async () => {
  for (const fatalCode of ["AUTH_INVALID", "USAGE_LIMIT_EXCEEDED"] as const) {
    let translateCalls = 0;

    const engine = new BatchQueueEngine<string, string>(
      {
        projectId: `proj-fatal-${fatalCode}`,
        mode: "ultra",
        items: makeQueuedItems(100),
        targetConcurrency: 4,
        minIntervalMs: 0,
        snapshotThrottleMs: 0,
      },
      {
        preparePage: async (pageId) => `img-${pageId}`,
        translatePage: async (_pageId, pageIndex, _prepared, _ancestor, signal) => {
          translateCalls += 1;
          if (pageIndex === 3) {
            throw new TranslationServiceError(fatalCode, `Fatal error: ${fatalCode}`, {
              httpStatus: fatalCode === "AUTH_INVALID" ? 401 : 402,
            });
          }
          await delay(25, signal);
          return `ok-${pageIndex}`;
        },
        checkpointPage: async () => ({ blocksCount: 2 }),
        getAncestorContext: () => null,
      }
    );

    const finalSnapshot = await engine.start();

    assert.equal(finalSnapshot.status, "paused");
    assert.equal(finalSnapshot.fatalError?.code, fatalCode);
    assert.ok(
      translateCalls < 8,
      `Expected < 8 total translate calls for ${fatalCode}, got ${translateCalls}`
    );
    assert.equal(finalSnapshot.activeWorkers, 0);
  }
});

test("4. 3-Cycle 429 RPD Exhaustion Auto-Pause preserves prior checkpoints", async () => {
  const checkpointed: number[] = [];

  const engine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-rpd-autopause",
      mode: "safe",
      items: makeQueuedItems(20),
      targetConcurrency: 1,
      minIntervalMs: 0,
      baseBackoffMs: 15,
      rpdPauseCycleThreshold: 3,
      maxPageRateLimitRetries: 4,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex) => {
        if (pageIndex >= 4) {
          throw new TranslationServiceError("RATE_LIMIT", "Daily quota exhausted (429)", {
            httpStatus: 429,
            retryAfterMs: 15,
          });
        }
        return `ok-${pageIndex}`;
      },
      checkpointPage: async (_pageId, pageIndex) => {
        checkpointed.push(pageIndex);
        return { blocksCount: 4 };
      },
      getAncestorContext: () => null,
      random: () => 0,
    }
  );

  const finalSnapshot = await engine.start();

  assert.equal(finalSnapshot.status, "paused");
  assert.ok(finalSnapshot.pauseReason && finalSnapshot.pauseReason.includes("3 ciclos de 429"));
  assert.equal(finalSnapshot.completedCount, 4);
  assert.deepEqual(checkpointed, [0, 1, 2, 3]);
  // Page 4 remains queued so user can resume after switching provider/key
  const page4 = finalSnapshot.items.find((i) => i.pageIndex === 4);
  assert.equal(page4?.status, "queued");
});

test("5. Pause & Resume guarantees zero duplicates and zero dispatches while paused", async () => {
  const PAGE_COUNT = 50;
  const checkpointedIds: string[] = [];
  let isCurrentlyPaused = false;
  let dispatchedWhilePaused = false;
  let pauseTriggered = false;

  const engine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-pause-resume",
      mode: "fast",
      items: makeQueuedItems(PAGE_COUNT),
      targetConcurrency: 3,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => {
        if (isCurrentlyPaused) {
          dispatchedWhilePaused = true;
        }
        return `img-${pageId}`;
      },
      translatePage: async (_pageId, pageIndex, _prepared, _ancestor, signal) => {
        await delay(8, signal);
        return `ok-${pageIndex}`;
      },
      checkpointPage: async (pageId) => {
        checkpointedIds.push(pageId);
        if (!pauseTriggered && checkpointedIds.length >= 12) {
          pauseTriggered = true;
          isCurrentlyPaused = true;
          engine.pause("Pausa de teste");
        }
        return { blocksCount: 3 };
      },
      getAncestorContext: () => null,
    }
  );

  const pausedSnapshot = await engine.start();

  assert.equal(pausedSnapshot.status, "paused");
  assert.equal(pausedSnapshot.activeWorkers, 0);
  assert.equal(dispatchedWhilePaused, false);
  const completedBeforeResume = pausedSnapshot.completedCount;
  assert.ok(completedBeforeResume >= 12 && completedBeforeResume < PAGE_COUNT);

  // Wait briefly to confirm nothing dispatches while paused
  await delay(30);
  assert.equal(checkpointedIds.length, completedBeforeResume);
  assert.equal(dispatchedWhilePaused, false);

  // Now resume and complete all remaining pages
  isCurrentlyPaused = false;
  const finalSnapshot = await engine.resume();

  assert.equal(finalSnapshot.status, "completed");
  assert.equal(finalSnapshot.completedCount, PAGE_COUNT);
  assert.equal(checkpointedIds.length, PAGE_COUNT);
  assert.equal(new Set(checkpointedIds).size, PAGE_COUNT);
});

test("6. AbortSignal Immediate Cancellation aborts in-flight workers and preserves checkpoints", async () => {
  const activeSignals: AbortSignal[] = [];
  const checkpointed: number[] = [];
  let cancelTriggered = false;

  const engine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-cancel-abort",
      mode: "fast",
      items: makeQueuedItems(30),
      targetConcurrency: 3,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex, _prepared, _ancestor, signal) => {
        // Let the first 3 pages complete quickly so we verify checkpoint preservation
        if (pageIndex < 3) {
          await delay(3, signal);
          return `fast-${pageIndex}`;
        }

        // Next 3 workers stay in flight long enough to all be active simultaneously
        activeSignals.push(signal);
        if (!cancelTriggered && activeSignals.length === 3) {
          cancelTriggered = true;
          setTimeout(() => engine.cancel(), 5);
        }

        await delay(500, signal);
        return `slow-${pageIndex}`;
      },
      checkpointPage: async (_pageId, pageIndex) => {
        checkpointed.push(pageIndex);
        return { blocksCount: 2 };
      },
      getAncestorContext: () => null,
    }
  );

  const finalSnapshot = await engine.start();

  assert.equal(finalSnapshot.status, "cancelled");
  assert.equal(finalSnapshot.activeWorkers, 0);
  assert.equal(activeSignals.length, 3);
  for (const sig of activeSignals) {
    assert.equal(sig.aborted, true, "Every in-flight worker AbortSignal must be aborted");
  }
  assert.deepEqual(checkpointed.sort((a, b) => a - b), [0, 1, 2]);
  assert.equal(finalSnapshot.completedCount, 3);
  assert.equal(finalSnapshot.cancelledCount, 27);
});

test("7. Partial Failure + Isolated retryFailed() executes ONLY failed pages", async () => {
  const PAGE_COUNT = 100;
  const failIndices = new Set([7, 42, 99]);
  let injectFailures = true;
  const retryExecutedIndices: number[] = [];

  const engine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-retry-failed",
      mode: "ultra",
      items: makeQueuedItems(PAGE_COUNT),
      targetConcurrency: 4,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex, _prepared, _ancestor, signal) => {
        if (!injectFailures) {
          retryExecutedIndices.push(pageIndex);
        }
        await delay(1, signal);
        if (injectFailures && failIndices.has(pageIndex)) {
          throw new TranslationServiceError("BAD_REQUEST", `Bad image on page ${pageIndex}`, {
            httpStatus: 400,
          });
        }
        return `ok-${pageIndex}`;
      },
      checkpointPage: async () => ({ blocksCount: 3 }),
      getAncestorContext: () => null,
    }
  );

  const firstRunSnapshot = await engine.start();

  assert.equal(firstRunSnapshot.status, "completed_with_errors");
  assert.equal(firstRunSnapshot.completedCount, 97);
  assert.equal(firstRunSnapshot.failedCount, 3);

  // Now retry ONLY failed items
  injectFailures = false;
  const secondRunSnapshot = await engine.retryFailed();

  assert.equal(secondRunSnapshot.status, "completed");
  assert.equal(secondRunSnapshot.completedCount, 100);
  assert.equal(secondRunSnapshot.failedCount, 0);
  assert.deepEqual(
    [...retryExecutedIndices].sort((a, b) => a - b),
    [7, 42, 99]
  );
});

test("8. Narrative Continuity: Safe (1x) exact chain vs ULTRA (4x) dynamic ancestor lookup", async () => {
  // 8A: Safe (1x) — page i MUST receive freshly translated page i-1
  const safeStore = new Map<number, string>();
  const safeObservedContext = new Map<number, string | null>();

  const safeEngine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-continuity-safe",
      mode: "safe",
      items: makeQueuedItems(10),
      targetConcurrency: 1,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex, _prepared, ancestorContext) => {
        safeObservedContext.set(pageIndex, ancestorContext);
        await delay(2);
        return `DIALOGO_PAG_${pageIndex}`;
      },
      checkpointPage: async (_pageId, pageIndex, result) => {
        safeStore.set(pageIndex, result);
        return { blocksCount: 1 };
      },
      getAncestorContext: (pageIndex) => {
        for (let idx = pageIndex - 1; idx >= 0; idx -= 1) {
          const val = safeStore.get(idx);
          if (val) return val;
        }
        return null;
      },
    }
  );

  const safeSnap = await safeEngine.start();
  assert.equal(safeSnap.status, "completed");
  assert.equal(safeObservedContext.get(0), null);
  for (let i = 1; i < 10; i += 1) {
    assert.equal(safeObservedContext.get(i), `DIALOGO_PAG_${i - 1}`);
  }

  // 8B: ULTRA (4x) — later pages receive latest dynamically completed ancestor (no stale closure!)
  const ultraStore = new Map<number, string>();
  const ultraObservedContext = new Map<number, string | null>();

  const ultraEngine = new BatchQueueEngine<string, string>(
    {
      projectId: "proj-continuity-ultra",
      mode: "ultra",
      items: makeQueuedItems(20),
      targetConcurrency: 4,
      minIntervalMs: 0,
      snapshotThrottleMs: 0,
    },
    {
      preparePage: async (pageId) => `img-${pageId}`,
      translatePage: async (_pageId, pageIndex, _prepared, ancestorContext) => {
        ultraObservedContext.set(pageIndex, ancestorContext);
        await delay(4);
        return `ULTRA_PAG_${pageIndex}`;
      },
      checkpointPage: async (_pageId, pageIndex, result) => {
        ultraStore.set(pageIndex, result);
        return { blocksCount: 1 };
      },
      getAncestorContext: (pageIndex) => {
        for (let idx = pageIndex - 1; idx >= 0; idx -= 1) {
          const val = ultraStore.get(idx);
          if (val) return val;
        }
        return null;
      },
    }
  );

  const ultraSnap = await ultraEngine.start();
  assert.equal(ultraSnap.status, "completed");
  // Pages after the initial wave (>= 8) MUST have received a non-null freshly completed ancestor!
  for (let i = 8; i < 20; i += 1) {
    const ctx = ultraObservedContext.get(i);
    assert.ok(
      ctx !== null && ctx !== undefined && ctx.startsWith("ULTRA_PAG_"),
      `Expected dynamic non-null ancestor for page ${i}, got ${ctx}`
    );
  }
});

test("9. Scope Resolution + Webtoon Slicing Geometry + Path Normalization + Retry-After Parser", () => {
  // 9A: Scope resolution across 100 pages (every 5th page already completed: 0, 5, 10, ..., 95 -> 20 completed)
  const completedIndices = new Set(
    Array.from({ length: 20 }, (_, i) => i * 5)
  );
  const pages = makePages(100, completedIndices);

  const untranslated = resolveTargetPages(pages, { kind: "untranslated" });
  assert.equal(untranslated.queued.length, 80);
  assert.equal(untranslated.skipped.length, 20);

  const allOverwrite = resolveTargetPages(pages, { kind: "all", overwriteCompleted: true });
  assert.equal(allOverwrite.queued.length, 100);
  assert.equal(allOverwrite.skipped.length, 0);

  const allSkipCompleted = resolveTargetPages(pages, { kind: "all", overwriteCompleted: false });
  assert.equal(allSkipCompleted.queued.length, 80);
  assert.equal(allSkipCompleted.skipped.length, 20);

  // Range 20..40 (1-indexed inclusive => indices 19..39, 21 pages; multiples of 5 in 19..39 are 20,25,30,35 => 4 completed)
  const rangeNoOverwrite = resolveTargetPages(pages, {
    kind: "range",
    startPage: 20,
    endPage: 40,
    overwriteCompleted: false,
  });
  assert.equal(rangeNoOverwrite.all.length, 21);
  assert.equal(rangeNoOverwrite.queued.length, 17);
  assert.equal(rangeNoOverwrite.skipped.length, 4);
  assert.equal(rangeNoOverwrite.all[0].pageIndex, 19);
  assert.equal(rangeNoOverwrite.all[20].pageIndex, 39);

  const rangeOverwrite = resolveTargetPages(pages, {
    kind: "range",
    startPage: 20,
    endPage: 40,
    overwriteCompleted: true,
  });
  assert.equal(rangeOverwrite.queued.length, 21);
  assert.equal(rangeOverwrite.skipped.length, 0);

  // nextN(95, 10) clamps cleanly at 100 => indices 95, 96, 97, 98, 99 (5 pages)
  const nextN = resolveTargetPages(pages, { kind: "nextN", fromIndex: 95, count: 10 });
  assert.equal(nextN.queued.length, 5);
  assert.deepEqual(
    nextN.queued.map((i) => i.pageIndex),
    [95, 96, 97, 98, 99]
  );

  // 9B: Webtoon slicing geometry
  const normalSlices = computeWebtoonSlices(1400, 2000);
  assert.equal(normalSlices.length, 1);
  assert.deepEqual(normalSlices[0], { index: 0, y: 0, height: 2000, width: 1400 });

  const webtoonSlices = computeWebtoonSlices(800, 12500, 2400, 120);
  assert.ok(webtoonSlices.length > 1);
  assert.equal(webtoonSlices[0].y, 0);
  const lastSlice = webtoonSlices[webtoonSlices.length - 1];
  assert.equal(lastSlice.y + lastSlice.height, 12500);
  for (let i = 0; i < webtoonSlices.length; i += 1) {
    assert.ok(webtoonSlices[i].height <= 2400, `Slice ${i} exceeds max height`);
    assert.equal(webtoonSlices[i].width, 800);
    if (i > 0) {
      const prevEnd = webtoonSlices[i - 1].y + webtoonSlices[i - 1].height;
      const overlap = prevEnd - webtoonSlices[i].y;
      assert.equal(overlap, 120, `Slice ${i} should overlap by 120px`);
    }
  }

  // Degenerate sliver guard (e.g. 11580 where raw remainder would be tiny 180px)
  const sliverChecked = computeWebtoonSlices(800, 11580, 2400, 120);
  const tail = sliverChecked[sliverChecked.length - 1];
  assert.equal(tail.y + tail.height, 11580);
  assert.ok(tail.height >= 320 && tail.height <= 2400);

  // 9C: Path normalization (asset.localhost, spaces, accents, CJK, malformed '%')
  assert.equal(
    normalizeLocalFsPath(
      "https://asset.localhost/C%3A%2FUsers%2Flevib%2Fmy%20manga%2F%E6%BC%AB%E7%94%BB_01.jpg"
    ),
    "C:/Users/levib/my manga/漫画_01.jpg"
  );
  assert.equal(
    normalizeLocalFsPath("C:\\Users\\levib\\100% real\\caf%C3%A9_02.png"),
    "C:/Users/levib/100% real/café_02.png"
  );

  // 9D: Duration & Retry-After parser
  assert.equal(parseDurationStringMs("34s"), 34_000);
  assert.equal(parseDurationStringMs("1m12.5s"), 72_500);
  assert.equal(parseDurationStringMs("840ms"), 840);
  assert.equal(parseDurationStringMs("2h1m3s"), 7_263_000);
  assert.equal(parseDurationStringMs("15"), 15_000);

  assert.equal(parseRetryAfterMs({ "Retry-After": "45" }), 45_000);
  const nowFixed = Date.UTC(2026, 9, 21, 7, 27, 0);
  assert.equal(
    parseRetryAfterMs({ "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT" }, undefined, nowFixed),
    60_000
  );
  assert.equal(
    parseRetryAfterMs({ "x-ratelimit-reset-requests": "1m12.5s" }),
    72_500
  );
  assert.equal(
    parseRetryAfterMs({ "x-ratelimit-reset-tokens": "840ms" }),
    840
  );
  assert.equal(
    parseRetryAfterMs(undefined, [
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "34s" },
    ]),
    34_000
  );
  assert.equal(
    parseRetryAfterMs(undefined, [
      {
        "@type": "type.googleapis.com/google.rpc.RetryInfo",
        retryDelay: { seconds: 12, nanos: 500_000_000 },
      },
    ]),
    12_500
  );

  // 9E: Provider profiles & estimator sanity
  const orFree = getProviderRateProfile({
    engine: "openaiCompatible",
    openAiProvider: "openrouter",
    openRouterModelMode: "auto-free",
  });
  assert.equal(orFree.maxConcurrency, 2);
  assert.equal(orFree.rpdWarningThreshold, 50);
  const orFreeEstimate = estimateBatchRun(40, orFree, "ultra", {
    secondPassEnabled: true,
    thinkingEnabled: false,
  });
  assert.equal(orFreeEstimate.estimatedRequests, 80);
  assert.ok(orFreeEstimate.warnings.length >= 2);

  // 9F: Duck-typed ChatGPT OAuth & provider error classification
  const chatGptUsageErr = classifyUnknownTranslationError({
    name: "ChatGptRequestError",
    code: "subscription_sharing_usage_limit_exceeded",
    status: 429,
    message: "Weekly usage limit reached",
    requestId: "req_abc123",
  });
  assert.equal(chatGptUsageErr.code, "USAGE_LIMIT_EXCEEDED");
  assert.equal(chatGptUsageErr.fatalForBatch, true);
  assert.equal(chatGptUsageErr.requestId, "req_abc123");
});
