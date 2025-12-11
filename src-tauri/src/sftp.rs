use serde::{Deserialize, Serialize};
use ssh2::Session;
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Write},
    net::TcpStream,
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::command;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub is_file: bool,
    pub is_symlink: bool,
    pub permissions: u32,
    pub modified: Option<i64>,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
}

struct SftpSession {
    _sess: Session,
    sftp: ssh2::Sftp,
}

lazy_static::lazy_static! {
    static ref SFTP_SESSIONS: Mutex<HashMap<String, Arc<Mutex<SftpSession>>>> =
        Mutex::new(HashMap::new());
}

/// Connect to SFTP server
#[command]
pub fn sftp_connect(
    host: String,
    port: u16,
    user: String,
    password: String,
) -> Result<String, String> {
    println!("[sftp_connect] Connecting to {}:{}", host, port);

    let addr = format!("{}:{}", host, port);
    let tcp = TcpStream::connect(&addr)
        .map_err(|e| format!("TCP connect error to {}: {}", addr, e))?;
    tcp.set_read_timeout(Some(Duration::from_secs(15))).ok();
    tcp.set_write_timeout(Some(Duration::from_secs(15))).ok();

    let mut sess = Session::new().map_err(|e| format!("Session::new FAIL: {}", e))?;
    sess.set_tcp_stream(tcp);
    sess.handshake()
        .map_err(|e| format!("SSH handshake error: {}", e))?;
    sess.userauth_password(&user, &password)
        .map_err(|e| format!("SSH auth error: {}", e))?;

    if !sess.authenticated() {
        return Err("SSH authentication failed".into());
    }

    let sftp = sess.sftp().map_err(|e| format!("SFTP init error: {}", e))?;

    let id = Uuid::new_v4().to_string();
    let sftp_session = Arc::new(Mutex::new(SftpSession { _sess: sess, sftp }));

    {
        let mut map = SFTP_SESSIONS.lock().unwrap();
        map.insert(id.clone(), sftp_session);
    }

    println!("[sftp_connect] Connected, session id: {}", id);
    Ok(id)
}

/// List directory contents
#[command]
pub fn sftp_list_dir(session_id: String, path: String) -> Result<Vec<FileInfo>, String> {
    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?;
    let session = session.lock().unwrap();

    let dir_path = Path::new(&path);
    let entries = session
        .sftp
        .readdir(dir_path)
        .map_err(|e| format!("Failed to read directory {}: {}", path, e))?;

    let mut files = Vec::new();
    for (entry_path, stat) in entries {
        let name = entry_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();

        if name == "." || name == ".." {
            continue;
        }

        files.push(FileInfo {
            name: name.clone(),
            path: entry_path.to_string_lossy().to_string(),
            size: stat.size.unwrap_or(0),
            is_dir: stat.is_dir(),
            is_file: stat.is_file(),
            is_symlink: stat.file_type().is_symlink(),
            permissions: stat.perm.unwrap_or(0),
            modified: stat.mtime.map(|t| t as i64),
            uid: stat.uid,
            gid: stat.gid,
        });
    }

    // Sort: directories first, then by name
    files.sort_by(|a, b| {
        if a.is_dir == b.is_dir {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        } else if a.is_dir {
            std::cmp::Ordering::Less
        } else {
            std::cmp::Ordering::Greater
        }
    });

    Ok(files)
}

/// Download file from remote to local
#[command]
pub fn sftp_download(
    session_id: String,
    remote_path: String,
    local_path: String,
) -> Result<(), String> {
    println!("[sftp_download] {} -> {}", remote_path, local_path);

    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?
        .clone();
    drop(map);

    let session_lock = session.lock().unwrap();

    // Open remote file
    let mut remote_file = session_lock
        .sftp
        .open(Path::new(&remote_path))
        .map_err(|e| format!("Failed to open remote file: {}", e))?;

    // Create local file
    let mut local_file =
        File::create(&local_path).map_err(|e| format!("Failed to create local file: {}", e))?;

    // Copy data
    let mut buffer = vec![0u8; 1024 * 1024]; // 1MB buffer
    loop {
        let n = remote_file
            .read(&mut buffer)
            .map_err(|e| format!("Failed to read from remote: {}", e))?;
        if n == 0 {
            break;
        }
        local_file
            .write_all(&buffer[..n])
            .map_err(|e| format!("Failed to write to local: {}", e))?;
    }

    println!("[sftp_download] Download complete");
    Ok(())
}

/// Upload file from local to remote
#[command]
pub fn sftp_upload(
    session_id: String,
    local_path: String,
    remote_path: String,
) -> Result<(), String> {
    println!("[sftp_upload] {} -> {}", local_path, remote_path);

    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?
        .clone();
    drop(map);

    let session_lock = session.lock().unwrap();

    // Open local file
    let mut local_file =
        File::open(&local_path).map_err(|e| format!("Failed to open local file: {}", e))?;

    // Create remote file
    let mut remote_file = session_lock
        .sftp
        .create(Path::new(&remote_path))
        .map_err(|e| format!("Failed to create remote file: {}", e))?;

    // Copy data
    let mut buffer = vec![0u8; 1024 * 1024]; // 1MB buffer
    loop {
        let n = local_file
            .read(&mut buffer)
            .map_err(|e| format!("Failed to read from local: {}", e))?;
        if n == 0 {
            break;
        }
        remote_file
            .write_all(&buffer[..n])
            .map_err(|e| format!("Failed to write to remote: {}", e))?;
    }

    println!("[sftp_upload] Upload complete");
    Ok(())
}

/// Delete file or directory
#[command]
pub fn sftp_delete(session_id: String, path: String) -> Result<(), String> {
    println!("[sftp_delete] {}", path);

    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?;
    let session_lock = session.lock().unwrap();

    let remote_path = Path::new(&path);

    // Check if it's a directory or file
    let stat = session_lock
        .sftp
        .stat(remote_path)
        .map_err(|e| format!("Failed to stat {}: {}", path, e))?;

    if stat.is_dir() {
        session_lock
            .sftp
            .rmdir(remote_path)
            .map_err(|e| format!("Failed to remove directory {}: {}", path, e))?;
    } else {
        session_lock
            .sftp
            .unlink(remote_path)
            .map_err(|e| format!("Failed to delete file {}: {}", path, e))?;
    }

    println!("[sftp_delete] Deleted successfully");
    Ok(())
}

/// Create directory
#[command]
pub fn sftp_mkdir(session_id: String, path: String) -> Result<(), String> {
    println!("[sftp_mkdir] {}", path);

    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?;
    let session_lock = session.lock().unwrap();

    session_lock
        .sftp
        .mkdir(Path::new(&path), 0o755)
        .map_err(|e| format!("Failed to create directory {}: {}", path, e))?;

    println!("[sftp_mkdir] Directory created successfully");
    Ok(())
}

/// Rename/move file or directory
#[command]
pub fn sftp_rename(session_id: String, old_path: String, new_path: String) -> Result<(), String> {
    println!("[sftp_rename] {} -> {}", old_path, new_path);

    let map = SFTP_SESSIONS.lock().unwrap();
    let session = map
        .get(&session_id)
        .ok_or_else(|| format!("SFTP session {} not found", session_id))?;
    let session_lock = session.lock().unwrap();

    session_lock
        .sftp
        .rename(Path::new(&old_path), Path::new(&new_path), None)
        .map_err(|e| format!("Failed to rename {} to {}: {}", old_path, new_path, e))?;

    println!("[sftp_rename] Renamed successfully");
    Ok(())
}

/// Close SFTP session
#[command]
pub fn sftp_close(session_id: String) -> Result<(), String> {
    let mut map = SFTP_SESSIONS.lock().unwrap();
    if map.remove(&session_id).is_some() {
        println!("[sftp_close] Session {} closed", session_id);
        Ok(())
    } else {
        Err(format!("SFTP session {} not found", session_id))
    }
}
