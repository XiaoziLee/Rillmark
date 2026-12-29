//! Explicit PicGo-Core adapter. Only a private temporary raster is provided
//! to the selected uploader. No shell, document path or YAML arguments.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use url::Url;
const OUTPUT: u64 = 64 * 1024;

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    pub id: u64,
    #[serde(default)]
    check: bool,
    data: Option<String>,
}
pub fn failure(id: u64, message: &str) -> Value {
    json!({"type":"uploadedImage","id":id,"message":message})
}

fn program() -> Option<PathBuf> {
    #[cfg(windows)]
    let names = [
        "AppData/Local/Programs/PicGo/picgo.exe",
        "scoop/shims/picgo.exe",
    ];
    #[cfg(not(windows))]
    let names = [".local/bin/picgo", ".npm-global/bin/picgo"];
    let mut paths = Vec::new();
    #[cfg(not(windows))]
    for path in [
        "/opt/homebrew/bin/picgo",
        "/usr/local/bin/picgo",
        "/usr/bin/picgo",
    ] {
        paths.push(PathBuf::from(path));
    }
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("ProgramFiles") {
        paths.push(PathBuf::from(root).join("PicGo-Core/picgo.exe"))
    }
    if let Some(home) = dirs::home_dir() {
        paths.extend(names.iter().map(|n| home.join(n)));
    }
    paths.into_iter().find(|p| p.is_absolute() && p.is_file())
}

fn raster(data: &str) -> io::Result<(&'static str, Vec<u8>)> {
    let invalid = || io::Error::other("请选择 8 MiB 内的 PNG、JPEG、WebP 或 GIF");
    let (kind, s) = data.split_once(";base64,").ok_or_else(invalid)?;
    let ext = match kind {
        "data:image/png" => "png",
        "data:image/gif" => "gif",
        "data:image/jpeg" => "jpg",
        "data:image/webp" => "webp",
        _ => return Err(invalid()),
    };
    if s.len() > 12 * 1024 * 1024 {
        return Err(invalid());
    }
    let bytes = STANDARD.decode(s).map_err(|_| invalid())?;
    if bytes.len() > 8 * 1024 * 1024
        || Some(crate::image::media_type(ext, &bytes)?) != kind.strip_prefix("data:")
    {
        return Err(invalid());
    }
    Ok((ext, bytes))
}

fn image_url(response: &str) -> Option<String> {
    let mut urls = response
        .lines()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"));
    let raw = urls.next()?;
    if urls.next().is_some()
        || raw.len() > 4000
        || raw.contains(['<', '>', '\\', '"'])
        || raw.contains(char::is_control)
        || raw.contains(char::is_whitespace)
    {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    if !url.has_host() || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    Some(url.into())
}
fn invoke(tool: &Path, work: &Path, file: Option<&Path>, timeout: Duration) -> io::Result<String> {
    let failed = || io::Error::other("PicGo-Core 运行失败，请检查本机配置");
    let mut command = Command::new(tool);
    if let Some(file) = file {
        command.arg("upload").arg(file);
    } else {
        command.arg("--version");
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
        command.env("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .current_dir(work)
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| failed())?;
    let output = child.stdout.take().ok_or_else(failed)?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = vec![];
        let result = output
            .take(OUTPUT + 1)
            .read_to_end(&mut bytes)
            .map(|_| bytes);
        let _ = tx.send(result);
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(exit)) => {
                if !exit.success() {
                    return Err(failed());
                }
                break;
            }
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(io::Error::other("PicGo-Core 超时，未更改文稿"));
            }
        }
    }
    let bytes = rx
        .recv_timeout(Duration::from_secs(1))
        .map_err(|_| failed())??;
    if bytes.len() as u64 > OUTPUT {
        return Err(failed());
    }
    String::from_utf8(bytes).map_err(|_| failed())
}
impl Upload {
    fn run(&self, tool: &Path, timeout: Duration) -> io::Result<Value> {
        let id = self.id;
        let tmp = tempfile::tempdir()?;
        if self.check {
            if self.data.is_some() {
                return Err(io::Error::other("检查工具时不能发送图片"));
            }
            let version = invoke(tool, tmp.path(), None, timeout)?;
            let version = version.trim();
            if version.len() > 50
                || !version.contains('.')
                || !version
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || ".-+".contains(c))
            {
                return Err(io::Error::other("无法验证 PicGo-Core 版本"));
            }
            return Ok(json!({"type":"uploadedImage","id":id,"version":version}));
        }
        let (ext, bytes) = raster(self.data.as_deref().unwrap_or(""))?;
        let name = tmp
            .path()
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .trim_start_matches('.')
            .to_owned();
        let file = tmp.path().join(format!("image-{name}.{ext}"));
        fs::write(&file, bytes)?;
        let output = invoke(tool, tmp.path(), Some(&file), timeout)?;
        let Some(url) = image_url(&output) else {
            return Err(io::Error::other("上传器没有返回唯一可用的图片网址"));
        };
        Ok(json!({"type":"uploadedImage","id":id,"url":url}))
    }
    pub fn execute(self) -> Value {
        let Some(tool) = program() else {
            return failure(self.id, "没有找到 PicGo-Core，请先在本机安装并配置图床");
        };
        self.run(&tool, Duration::from_secs(if self.check { 5 } else { 45 }))
            .unwrap_or_else(|e| failure(self.id, &e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_one_address_and_no_private_or_non_http_links() {
        assert_eq!(
            image_url("[PicGo SUCCESS]:\nhttps://example.invalid/images/1.png\n").as_deref(),
            Some("https://example.invalid/images/1.png")
        );
        for bad in [
            "",
            "file:///tmp/local",
            "html\n",
            "https://example.invalid/a\nhttps://example.invalid/b",
            "http://user:pass@example.invalid/x",
            "https://example.invalid/space x",
        ] {
            assert!(image_url(bad).is_none())
        }
        assert!(raster("data:image/jpeg;base64,Zm9v").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn local_standin_checks_version_and_raster_timeout_and_output_without_network() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let tool = tmp.path().join("fake picgo");
        fs::write(
            &tool,
            r#"#!/bin/sh
if [ "$1" = '--version' ]; then echo 1.8.0; exit; fi
[ "$1" = 'upload' ] && [ "$#" = 2 ] && [ -s "$2" ] && [ "$(dirname "$2")" -ef . ] || exit 2
echo '[PicGo SUCCESS]:'
echo 'https://example.invalid/test.png'
"#,
        )
        .unwrap();
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o700)).unwrap();
        let verify = Upload {
            id: 1,
            check: true,
            data: None,
        };
        assert_eq!(
            verify.run(&tool, Duration::from_secs(3)).unwrap()["version"],
            "1.8.0"
        );
        let data = format!(
            "data:image/png;base64,{}",
            STANDARD.encode(include_bytes!("../../docs/media/Rillmark.png"))
        );
        let test = Upload {
            id: 2,
            data: Some(data),
            check: false,
        };
        assert_eq!(
            test.run(&tool, Duration::from_secs(3)).unwrap()["url"],
            "https://example.invalid/test.png"
        );
        fs::write(&tool, "#!/bin/sh\nexec sleep 1\n").unwrap();
        assert!(test.run(&tool, Duration::from_millis(45)).is_err());
    }
}
