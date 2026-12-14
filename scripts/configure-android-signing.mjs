#!/usr/bin/env node
/**
 * Configures Android release signing for Tauri 2.x generated Gradle projects.
 * Zero external dependencies (pure ESM Node).
 *
 * Usage:
 *   node scripts/configure-android-signing.mjs --validate-only
 *   node scripts/configure-android-signing.mjs [--android-dir <path>]
 */

import fs from "node:fs";
import path from "node:path";

const REQUIRED_ENV_VARS = [
  "ANDROID_KEYSTORE_BASE64",
  "ANDROID_KEY_ALIAS",
  "ANDROID_KEYSTORE_PASSWORD",
  "ANDROID_KEY_PASSWORD",
];

function fail(message) {
  console.error(`[configure-android-signing] ERROR: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let validateOnly = false;
  let androidDir = path.resolve(process.cwd(), "src-tauri", "gen", "android");

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--validate-only") {
      validateOnly = true;
    } else if (arg === "--android-dir") {
      const next = argv[i + 1];
      if (!next) {
        fail("Missing value after --android-dir");
      }
      androidDir = path.resolve(process.cwd(), next);
      i += 1;
    } else if (arg.startsWith("--android-dir=")) {
      const value = arg.slice("--android-dir=".length);
      if (!value) {
        fail("Empty value for --android-dir=");
      }
      androidDir = path.resolve(process.cwd(), value);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/configure-android-signing.mjs [--validate-only] [--android-dir <path>]",
      );
      process.exit(0);
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }

  return { validateOnly, androidDir };
}

function validateSecrets(env) {
  const missing = REQUIRED_ENV_VARS.filter((name) => {
    const value = env[name];
    return typeof value !== "string" || value.trim().length === 0;
  });

  if (missing.length > 0) {
    fail(
      `Missing or empty required Android signing secret(s): ${missing.join(", ")}. ` +
        "Configure them in GitHub Repository Secrets before running the Android APK pipeline.",
    );
  }

  const rawBase64 = env.ANDROID_KEYSTORE_BASE64.replace(/\s+/g, "");
  if (
    rawBase64.length === 0 ||
    rawBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64)
  ) {
    fail("ANDROID_KEYSTORE_BASE64 is not valid base64 data.");
  }

  const keystoreBuffer = Buffer.from(rawBase64, "base64");
  if (keystoreBuffer.length === 0) {
    fail("ANDROID_KEYSTORE_BASE64 decoded to an empty buffer.");
  }

  return {
    keystoreBuffer,
    keyAlias: env.ANDROID_KEY_ALIAS,
    storePassword: env.ANDROID_KEYSTORE_PASSWORD,
    keyPassword: env.ANDROID_KEY_PASSWORD,
  };
}

function escapeJavaPropertyValue(value) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
}

/**
 * Finds the matching closing brace index `{ ... }` starting at `openBraceIndex`,
 * skipping string literals and `//` or `/* ... *\/` comments.
 */
function findMatchingBrace(source, openBraceIndex) {
  let depth = 0;
  let i = openBraceIndex;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        i += 1;
      }
      i += 2;
      continue;
    }

    // String literal (Kotlin supports triple quotes """...""" and normal "...")
    if (ch === '"') {
      if (source.slice(i, i + 3) === '"""') {
        i += 3;
        while (i < len && source.slice(i, i + 3) !== '"""') {
          i += 1;
        }
        i += 3;
        continue;
      }
      i += 1;
      while (i < len) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }

    i += 1;
  }

  return -1;
}

/**
 * Finds a named Kotlin DSL block inside `source[start..end)` matching `headerRegex`
 * (which must match up to and including the opening `{`).
 */
function findBlock(source, start, end, headerRegex) {
  const slice = source.slice(start, end);
  const match = headerRegex.exec(slice);
  if (!match) {
    return null;
  }
  const matchStart = start + match.index;
  const openBraceIndex = matchStart + match[0].lastIndexOf("{");
  const closeBraceIndex = findMatchingBrace(source, openBraceIndex);
  if (closeBraceIndex === -1 || closeBraceIndex >= end) {
    return null;
  }
  return {
    matchStart,
    openBraceIndex,
    closeBraceIndex,
  };
}

function getLineIndent(source, index) {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  const linePrefix = source.slice(lineStart, index);
  const indentMatch = /^[ \t]*/.exec(linePrefix);
  return indentMatch ? indentMatch[0] : "";
}

function patchBuildGradleKts(originalContent) {
  const lineEnding = originalContent.includes("\r\n") ? "\r\n" : "\n";
  let content = originalContent;

  // 1. Ensure java.util.Properties import is present (idempotent)
  if (!/^\s*import\s+java\.util\.Properties\b/m.test(content)) {
    content = `import java.util.Properties${lineEnding}${content}`;
  }

  // 2. Locate top-level `android { ... }` block
  const androidBlock = findBlock(content, 0, content.length, /(?:^|\n)[ \t]*android\s*\{/);
  if (!androidBlock) {
    fail("Could not locate `android { ... }` block in app/build.gradle.kts.");
  }

  // 3. Ensure `keystorePropertiesFile` and `keystoreProperties` loader are present before `android {`
  if (!content.includes('rootProject.file("keystore.properties")')) {
    const loaderSnippet = [
      'val keystorePropertiesFile = rootProject.file("keystore.properties")',
      "val keystoreProperties = Properties()",
      "if (keystorePropertiesFile.exists()) {",
      "    keystorePropertiesFile.inputStream().use { keystoreProperties.load(it) }",
      "}",
      "",
    ].join(lineEnding);

    const insertPos =
      content[androidBlock.matchStart] === "\n"
        ? androidBlock.matchStart + 1
        : androidBlock.matchStart;
    content =
      content.slice(0, insertPos) +
      loaderSnippet +
      lineEnding +
      content.slice(insertPos);
  }

  // Re-locate `android { ... }` after potential top-level edits
  const updatedAndroid = findBlock(content, 0, content.length, /(?:^|\n)[ \t]*android\s*\{/);
  if (!updatedAndroid) {
    fail("Lost `android { ... }` block after adding keystoreProperties loader.");
  }

  // 4. Locate `buildTypes { ... }` inside `android { ... }`
  const buildTypesBlock = findBlock(
    content,
    updatedAndroid.openBraceIndex + 1,
    updatedAndroid.closeBraceIndex,
    /(?:^|\n)[ \t]*buildTypes\s*\{/,
  );
  if (!buildTypesBlock) {
    fail("Could not locate `buildTypes { ... }` block inside `android` in app/build.gradle.kts.");
  }

  // 5. Locate `release` buildType inside `buildTypes { ... }`
  const releaseBlock = findBlock(
    content,
    buildTypesBlock.openBraceIndex + 1,
    buildTypesBlock.closeBraceIndex,
    /(?:^|\n)[ \t]*(?:getByName\(\s*"release"\s*\)|create\(\s*"release"\s*\)|release)\s*\{/,
  );
  if (!releaseBlock) {
    fail(
      'Could not locate `getByName("release")` or `release` block inside `buildTypes` in app/build.gradle.kts.',
    );
  }

  // 6. Attach `signingConfig = signingConfigs.getByName("release")` inside release block (idempotent)
  const releaseBody = content.slice(
    releaseBlock.openBraceIndex + 1,
    releaseBlock.closeBraceIndex,
  );
  const desiredSigningLine = 'signingConfig = signingConfigs.getByName("release")';
  if (!releaseBody.includes(desiredSigningLine)) {
    if (/\bsigningConfig\s*=/.test(releaseBody)) {
      const patchedReleaseBody = releaseBody.replace(
        /\bsigningConfig\s*=[^\r\n]*/,
        desiredSigningLine,
      );
      content =
        content.slice(0, releaseBlock.openBraceIndex + 1) +
        patchedReleaseBody +
        content.slice(releaseBlock.closeBraceIndex);
    } else {
      const releaseIndent = getLineIndent(content, releaseBlock.matchStart + 1);
      const innerIndent = `${releaseIndent}    `;
      const insertion = `${lineEnding}${innerIndent}${desiredSigningLine}`;
      content =
        content.slice(0, releaseBlock.openBraceIndex + 1) +
        insertion +
        content.slice(releaseBlock.openBraceIndex + 1);
    }
  }

  // 7. Re-locate `android` and `buildTypes` and ensure `signingConfigs` has `"release"` (idempotent)
  const finalAndroid = findBlock(content, 0, content.length, /(?:^|\n)[ \t]*android\s*\{/);
  if (!finalAndroid) {
    fail("Lost `android { ... }` block while configuring signingConfigs.");
  }

  const existingSigningConfigs = findBlock(
    content,
    finalAndroid.openBraceIndex + 1,
    finalAndroid.closeBraceIndex,
    /(?:^|\n)[ \t]*signingConfigs\s*\{/,
  );

  const releaseSigningConfigSnippet = (indent) =>
    [
      `${indent}    create("release") {`,
      `${indent}        if (keystorePropertiesFile.exists()) {`,
      `${indent}            val alias = keystoreProperties.getProperty("keyAlias")?.trim().orEmpty()`,
      `${indent}            val kPass = keystoreProperties.getProperty("keyPassword")?.trim().orEmpty()`,
      `${indent}            val sFile = keystoreProperties.getProperty("storeFile")?.trim().orEmpty()`,
      `${indent}            val sPass = keystoreProperties.getProperty("storePassword")?.trim().orEmpty()`,
      `${indent}            if (alias.isEmpty() || kPass.isEmpty() || sFile.isEmpty() || sPass.isEmpty()) {`,
      `${indent}                throw GradleException("keystore.properties is missing required signing keys.")`,
      `${indent}            }`,
      `${indent}            keyAlias = alias`,
      `${indent}            keyPassword = kPass`,
      `${indent}            storeFile = rootProject.file(sFile)`,
      `${indent}            storePassword = sPass`,
      `${indent}        }`,
      `${indent}    }`,
    ].join(lineEnding);

  if (existingSigningConfigs) {
    const signingBody = content.slice(
      existingSigningConfigs.openBraceIndex + 1,
      existingSigningConfigs.closeBraceIndex,
    );
    const hasReleaseConfig =
      /(?:create|getByName|register)\(\s*"release"\s*\)|\brelease\s*\{/.test(signingBody);

    if (!hasReleaseConfig) {
      const scIndent = getLineIndent(content, existingSigningConfigs.matchStart + 1);
      const snippet = `${lineEnding}${releaseSigningConfigSnippet(scIndent)}`;
      content =
        content.slice(0, existingSigningConfigs.openBraceIndex + 1) +
        snippet +
        content.slice(existingSigningConfigs.openBraceIndex + 1);
    } else if (!signingBody.includes("keystoreProperties")) {
      fail(
        'Pre-existing `signingConfigs` already defines a "release" entry that does not use `keystoreProperties`. Refusing to overwrite.',
      );
    }
  } else {
    const finalBuildTypes = findBlock(
      content,
      finalAndroid.openBraceIndex + 1,
      finalAndroid.closeBraceIndex,
      /(?:^|\n)[ \t]*buildTypes\s*\{/,
    );
    if (!finalBuildTypes) {
      fail("Lost `buildTypes { ... }` block while inserting signingConfigs.");
    }
    const btIndent = getLineIndent(content, finalBuildTypes.matchStart + 1);
    const signingConfigsBlock = [
      `${btIndent}signingConfigs {`,
      releaseSigningConfigSnippet(btIndent),
      `${btIndent}}`,
      "",
    ].join(lineEnding);

    const insertPos =
      content[finalBuildTypes.matchStart] === "\n"
        ? finalBuildTypes.matchStart + 1
        : finalBuildTypes.matchStart;
    content =
      content.slice(0, insertPos) +
      signingConfigsBlock +
      lineEnding +
      content.slice(insertPos);
  }

  return content;
}

function findFileRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findFileRecursive(full, targetName);
      if (nested) return nested;
    } else if (entry.name === targetName) {
      return full;
    }
  }
  return null;
}

function patchMainActivityInsets(androidDir) {
  const javaRoot = path.join(androidDir, "app", "src", "main", "java");
  const mainActivityPath = findFileRecursive(javaRoot, "MainActivity.kt");
  if (!mainActivityPath) {
    console.warn(`[configure-android-signing] WARNING: MainActivity.kt not found under ${javaRoot}`);
    return;
  }

  const original = fs.readFileSync(mainActivityPath, "utf8");
  if (original.includes("setOnApplyWindowInsetsListener")) {
    console.log(`[configure-android-signing] ${mainActivityPath} already handles WindowInsets.`);
    return;
  }

  const pkgMatch = /^\s*package\s+([\w.]+)/m.exec(original);
  const pkgLine = pkgMatch ? `package ${pkgMatch[1]}` : "package com.levib.mangaitranslator";

  const patched = [
    pkgLine,
    "",
    "import android.graphics.Color",
    "import android.os.Bundle",
    "import android.view.View",
    "import androidx.core.view.ViewCompat",
    "import androidx.core.view.WindowInsetsCompat",
    "",
    "class MainActivity : TauriActivity() {",
    "  override fun onCreate(savedInstanceState: Bundle?) {",
    "    super.onCreate(savedInstanceState)",
    "    val contentView = findViewById<View>(android.R.id.content)",
    '    contentView.setBackgroundColor(Color.parseColor("#181A22"))',
    "    ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, windowInsets ->",
    "      val insets = windowInsets.getInsets(",
    "        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()",
    "      )",
    "      view.setPadding(insets.left, insets.top, insets.right, insets.bottom)",
    "      WindowInsetsCompat.CONSUMED",
    "    }",
    "    ViewCompat.requestApplyInsets(contentView)",
    "  }",
    "}",
    "",
  ].join("\n");

  fs.writeFileSync(mainActivityPath, patched, "utf8");
  console.log(`[configure-android-signing] Patched ${mainActivityPath} with systemBars + IME WindowInsets padding.`);
}

function copyAndroidIcons(androidDir) {
  const iconsSrc = path.resolve(process.cwd(), "src-tauri", "icons", "android");
  const resDest = path.join(androidDir, "app", "src", "main", "res");

  if (!fs.existsSync(iconsSrc)) {
    console.warn(`[configure-android-signing] WARNING: Android icons folder not found at ${iconsSrc}`);
    return;
  }

  fs.mkdirSync(resDest, { recursive: true });
  fs.cpSync(iconsSrc, resDest, { recursive: true, force: true });
  console.log(`[configure-android-signing] Copied custom MangAI Android icons from ${iconsSrc} to ${resDest}.`);
}

function patchAndroidVersionCode() {
  const explicitCode = Number(process.env.ANDROID_VERSION_CODE || "");
  const runNumber = Number(process.env.GITHUB_RUN_NUMBER || "");
  if (
    !(Number.isInteger(explicitCode) && explicitCode > 0) &&
    !(Number.isInteger(runNumber) && runNumber > 0)
  ) {
    return;
  }

  const tauriConfPath = path.resolve(process.cwd(), "src-tauri", "tauri.conf.json");
  if (!fs.existsSync(tauriConfPath)) {
    fail(`Expected Tauri config not found at ${tauriConfPath}`);
  }

  const config = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
  const versionStr = String(config.version || "0.5.0");
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(versionStr);
  const baseCode = match
    ? Number(match[1]) * 1_000_000 + Number(match[2]) * 1_000 + Number(match[3])
    : 5000;

  const computedCode =
    Number.isInteger(explicitCode) && explicitCode > 0
      ? explicitCode
      : baseCode + (runNumber % 999) + 1;

  if (!config.bundle || typeof config.bundle !== "object") {
    config.bundle = {};
  }
  if (!config.bundle.android || typeof config.bundle.android !== "object") {
    config.bundle.android = {};
  }
  config.bundle.android.versionCode = computedCode;

  fs.writeFileSync(tauriConfPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  console.log(
    `[configure-android-signing] Set bundle.android.versionCode=${computedCode} in ${tauriConfPath} (version=${versionStr}).`,
  );
}

function main() {
  const { validateOnly, androidDir } = parseArgs(process.argv.slice(2));
  const secrets = validateSecrets(process.env);

  if (validateOnly) {
    console.log(
      `[configure-android-signing] All 4 Android signing secrets validated (${secrets.keystoreBuffer.length} keystore bytes).`,
    );
    return;
  }

  const gradlePath = path.join(androidDir, "app", "build.gradle.kts");
  if (!fs.existsSync(gradlePath)) {
    fail(
      `Expected Gradle file not found at ${gradlePath}. Run \`npx tauri android init --ci\` first.`,
    );
  }

  const keystorePath = path.join(androidDir, "release-keystore.jks");
  const propertiesPath = path.join(androidDir, "keystore.properties");

  fs.writeFileSync(keystorePath, secrets.keystoreBuffer, { mode: 0o600 });

  const propertiesContent = [
    `storeFile=${escapeJavaPropertyValue("release-keystore.jks")}`,
    `storePassword=${escapeJavaPropertyValue(secrets.storePassword)}`,
    `keyAlias=${escapeJavaPropertyValue(secrets.keyAlias)}`,
    `keyPassword=${escapeJavaPropertyValue(secrets.keyPassword)}`,
    "",
  ].join("\n");
  fs.writeFileSync(propertiesPath, propertiesContent, { encoding: "utf8", mode: 0o600 });

  const originalGradle = fs.readFileSync(gradlePath, "utf8");
  const patchedGradle = patchBuildGradleKts(originalGradle);
  if (patchedGradle !== originalGradle) {
    fs.writeFileSync(gradlePath, patchedGradle, "utf8");
    console.log(`[configure-android-signing] Patched ${gradlePath} with release signing config.`);
  } else {
    console.log(`[configure-android-signing] ${gradlePath} already configured (no changes needed).`);
  }

  patchMainActivityInsets(androidDir);
  copyAndroidIcons(androidDir);
  patchAndroidVersionCode();

  console.log(`[configure-android-signing] Wrote keystore to ${keystorePath}`);
  console.log(`[configure-android-signing] Wrote properties to ${propertiesPath}`);
}

main();
