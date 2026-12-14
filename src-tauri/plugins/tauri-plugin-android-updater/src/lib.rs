use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.levib.mangaitranslator.updater";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallApkNativeResult {
    pub launched: bool,
    pub permission_required: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    #[cfg(any(target_os = "android", target_os = "ios"))]
    #[error(transparent)]
    PluginInvoke(#[from] tauri::plugin::mobile::PluginInvokeError),
    #[error("Android updater plugin is only supported on Android")]
    UnsupportedPlatform,
}

pub type Result<T> = std::result::Result<T, Error>;

pub struct AndroidUpdater<R: Runtime> {
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<fn() -> R>,
    #[cfg(target_os = "android")]
    handle: tauri::plugin::PluginHandle<R>,
}

impl<R: Runtime> AndroidUpdater<R> {
    #[cfg(target_os = "android")]
    pub fn install_apk(&self, file_path: &str) -> Result<InstallApkNativeResult> {
        self.handle
            .run_mobile_plugin(
                "installApk",
                serde_json::json!({ "filePath": file_path }),
            )
            .map_err(Into::into)
    }

    #[cfg(not(target_os = "android"))]
    pub fn install_apk(&self, _file_path: &str) -> Result<InstallApkNativeResult> {
        Err(Error::UnsupportedPlatform)
    }

    #[cfg(target_os = "android")]
    pub fn open_install_permission_settings(&self) -> Result<()> {
        self.handle
            .run_mobile_plugin::<serde_json::Value>(
                "openInstallPermissionSettings",
                serde_json::json!({}),
            )
            .map(|_| ())
            .map_err(Into::into)
    }

    #[cfg(not(target_os = "android"))]
    pub fn open_install_permission_settings(&self) -> Result<()> {
        Err(Error::UnsupportedPlatform)
    }
}

pub trait AndroidUpdaterExt<R: Runtime> {
    fn android_updater(&self) -> &AndroidUpdater<R>;
}

impl<R: Runtime, T: Manager<R>> AndroidUpdaterExt<R> for T {
    fn android_updater(&self) -> &AndroidUpdater<R> {
        self.state::<AndroidUpdater<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("android-updater")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "AndroidUpdaterPlugin")?;
            #[cfg(not(target_os = "android"))]
            let _ = api;

            app.manage(AndroidUpdater {
                #[cfg(not(target_os = "android"))]
                _marker: std::marker::PhantomData::<fn() -> R>,
                #[cfg(target_os = "android")]
                handle,
            });
            Ok(())
        })
        .build()
}
