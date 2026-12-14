package com.levib.mangaitranslator.updater

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class InstallApkArgs {
    var filePath: String = ""
}

@TauriPlugin
class AndroidUpdaterPlugin(private val activity: Activity) : Plugin(activity) {

    @Command
    fun installApk(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(InstallApkArgs::class.java)
            if (args.filePath.isBlank()) {
                invoke.reject("Caminho do APK vazio.")
                return
            }

            val apkFile = File(args.filePath)
            if (!apkFile.exists() || !apkFile.isFile) {
                invoke.reject("Arquivo APK não encontrado: ${args.filePath}")
                return
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
                openUnknownSourcesSettings()
                val res = JSObject().apply {
                    put("launched", false)
                    put("permissionRequired", true)
                }
                invoke.resolve(res)
                return
            }

            val authority = "${activity.packageName}.apkupdater.fileprovider"
            val contentUri = FileProvider.getUriForFile(activity, authority, apkFile)

            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(installIntent)

            val res = JSObject().apply {
                put("launched", true)
                put("permissionRequired", false)
            }
            invoke.resolve(res)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Falha ao iniciar instalação do APK.")
        }
    }

    @Command
    fun openInstallPermissionSettings(invoke: Invoke) {
        try {
            openUnknownSourcesSettings()
            invoke.resolve()
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Falha ao abrir configurações de instalação.")
        }
    }

    private fun openUnknownSourcesSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
        }
    }
}
