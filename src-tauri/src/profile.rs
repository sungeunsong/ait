use rusqlite::{params, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use keyring::Entry;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub auth_type: String, // "password" or "key"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>, // Fallback storage when keyring unavailable
    pub profile_group: Option<String>,
    pub protocol: String, // "ssh", "sftp", "rdp"
    // RDP-specific fields
    pub rdp_domain: Option<String>,
    pub rdp_width: Option<i32>,
    pub rdp_height: Option<i32>,
    pub rdp_color_depth: Option<i32>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateProfileInput {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub auth_type: String,
    pub password: Option<String>,
    pub profile_group: Option<String>,
    #[serde(default = "default_protocol")]
    pub protocol: String,
    // RDP-specific fields
    pub rdp_domain: Option<String>,
    pub rdp_width: Option<i32>,
    pub rdp_height: Option<i32>,
    pub rdp_color_depth: Option<i32>,
}

fn default_protocol() -> String {
    "ssh".to_string()
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileInput {
    pub id: String,
    pub name: Option<String>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub user: Option<String>,
    pub auth_type: Option<String>,
    pub profile_group: Option<String>,
    pub protocol: Option<String>,
    // RDP-specific fields
    pub rdp_domain: Option<String>,
    pub rdp_width: Option<i32>,
    pub rdp_height: Option<i32>,
    pub rdp_color_depth: Option<i32>,
}

/// Check if keyring should be used based on environment
fn is_keyring_available() -> bool {
    // Check environment variable first
    if let Ok(env) = std::env::var("AIT_ENV") {
        if env.to_lowercase() == "dev" || env.to_lowercase() == "development" {
            println!("[Keyring] AIT_ENV={} detected - using database fallback", env);
            return false;
        }
    }

    // In production, try to use keyring
    match Entry::new("ait", "__test__") {
        Ok(entry) => {
            // Try to set/get a test password
            match entry.set_password("test") {
                Ok(_) => {
                    // Verify we can actually retrieve it
                    match entry.get_password() {
                        Ok(retrieved) if retrieved == "test" => {
                            let _ = entry.delete_credential();
                            true
                        }
                        _ => {
                            let _ = entry.delete_credential();
                            false
                        }
                    }
                }
                Err(_) => false,
            }
        }
        Err(_) => false,
    }
}

lazy_static::lazy_static! {
    static ref KEYRING_AVAILABLE: bool = {
        let available = is_keyring_available();
        if available {
            println!("[Keyring] OS Keychain available - using secure storage");
        } else {
            println!("[Keyring] OS Keychain NOT available - using database fallback");
        }
        available
    };
}

/// Get keyring entry for a profile
fn get_keyring_entry(profile_id: &str) -> Result<Entry, String> {
    // Use a simpler target name format for Windows
    // Windows Credential Manager uses "target_name" which is typically "service.account"
    let target_name = format!("ait:{}", profile_id);
    crate::log!("[Keyring] Creating entry with target_name='{}'", target_name);

    // Try using Entry::new_with_target for more control
    match Entry::new_with_target(&target_name, "ait", profile_id) {
        Ok(entry) => {
            crate::log!("[Keyring] ✓ Entry created with new_with_target");
            Ok(entry)
        }
        Err(e) => {
            crate::log!("[Keyring] Failed with new_with_target: {}, falling back to Entry::new", e);
            // Fallback to regular Entry::new
            Entry::new("ait", profile_id).map_err(|e| {
                crate::log!("[Keyring] Failed to create entry with Entry::new: {}", e);
                format!("Failed to access keyring: {}", e)
            })
        }
    }
}

/// Store password (keyring or database fallback)
pub fn store_password(profile_id: &str, password: &str) -> Result<(), String> {
    if *KEYRING_AVAILABLE {
        // Use OS keychain
        crate::log!("[Keyring] Storing password in OS keychain for profile: {}", profile_id);
        let entry = get_keyring_entry(profile_id)?;
        match entry.set_password(password) {
            Ok(_) => {
                crate::log!("[Keyring] ✓ Password stored in keychain");
                Ok(())
            }
            Err(e) => {
                crate::log!("[Keyring] ✗ Failed to store in keychain: {}", e);
                Err(format!("Failed to store password: {}", e))
            }
        }
    } else {
        // Fallback: Return Ok (password will be stored in database by caller)
        crate::log!("[Keyring] Using database fallback for profile: {}", profile_id);
        Ok(())
    }
}

/// Retrieve password (keyring or database fallback)
pub fn get_password(profile_id: &str) -> Result<Option<String>, String> {
    if *KEYRING_AVAILABLE {
        // Use OS keychain
        crate::log!("[Keyring] Retrieving password from OS keychain for profile: {}", profile_id);
        let entry = get_keyring_entry(profile_id)?;
        match entry.get_password() {
            Ok(password) => {
                crate::log!("[Keyring] ✓ Password retrieved from keychain (length: {} chars)", password.len());
                Ok(Some(password))
            }
            Err(keyring::Error::NoEntry) => {
                crate::log!("[Keyring] ⚠ No password in keychain for profile: {}", profile_id);
                crate::log!("[Keyring] NoEntry error - credential not found in Windows Credential Manager");
                Ok(None)
            }
            Err(keyring::Error::Invalid(msg, source)) => {
                crate::log!("[Keyring] ✗ Invalid error: {}, source: {}", msg, source);
                Err(format!("Invalid keyring operation: {}", msg))
            }
            Err(keyring::Error::PlatformFailure(e)) => {
                crate::log!("[Keyring] ✗ Platform failure: {:#?}", e);
                Err(format!("Windows Credential Manager error: {:#?}", e))
            }
            Err(e) => {
                crate::log!("[Keyring] ✗ Unknown keyring error: {:?}", e);
                Err(format!("Failed to retrieve password: {}", e))
            }
        }
    } else {
        // Fallback: Return None (password should be in database)
        crate::log!("[Keyring] Using database fallback for profile: {}", profile_id);
        Ok(None)
    }
}

/// Delete password from OS keychain
pub fn delete_password(profile_id: &str) -> Result<(), String> {
    let entry = get_keyring_entry(profile_id)?;
    match entry.delete_credential() {
        Ok(_) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()), // Already deleted
        Err(e) => Err(format!("Failed to delete password: {}", e)),
    }
}

/// Create a new profile
pub fn create_profile(conn: &Connection, input: CreateProfileInput) -> Result<Profile> {
    let now = chrono::Utc::now().timestamp();
    let id = Uuid::new_v4().to_string();

    crate::log!("[Profile] Creating new profile: {} (id: {})", input.name, id);

    let db_password = if let Some(ref password) = input.password {
        crate::log!("[Profile] Password provided (length: {} chars)", password.len());
        if *KEYRING_AVAILABLE {
            // Try to store in keychain
            crate::log!("[Profile] Attempting to store password in keychain for: {}", id);
            match store_password(&id, password) {
                Ok(_) => {
                    crate::log!("[Profile] ✓ Password stored in keychain");

                    // Verify it was actually stored
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    match get_password(&id) {
                        Ok(Some(retrieved)) if retrieved == *password => {
                            crate::log!("[Profile] ✓ Verified: Password successfully stored and retrieved");
                            None // Don't store in DB
                        }
                        Ok(Some(_)) => {
                            crate::log!("[Profile] ✗ WARNING: Retrieved password doesn't match!");
                            crate::log!("[Profile] Falling back to database storage");
                            Some(password.clone())
                        }
                        Ok(None) => {
                            crate::log!("[Profile] ✗ WARNING: Password not found after storing!");
                            crate::log!("[Profile] Falling back to database storage");
                            Some(password.clone())
                        }
                        Err(e) => {
                            crate::log!("[Profile] ✗ Failed to verify password: {}", e);
                            crate::log!("[Profile] Falling back to database storage");
                            Some(password.clone())
                        }
                    }
                }
                Err(e) => {
                    crate::log!("[Profile] ✗ Failed to store in keychain: {}", e);
                    crate::log!("[Profile] Falling back to database storage");
                    Some(password.clone())
                }
            }
        } else {
            // Store in database (fallback)
            crate::log!("[Profile] Storing password in database (keyring unavailable)");
            Some(password.clone())
        }
    } else {
        crate::log!("[Profile] No password provided");
        None
    };

    let profile = Profile {
        id: id.clone(),
        name: input.name,
        host: input.host,
        port: input.port,
        user: input.user,
        auth_type: input.auth_type,
        password: db_password.clone(),
        profile_group: input.profile_group,
        protocol: input.protocol,
        rdp_domain: input.rdp_domain,
        rdp_width: input.rdp_width,
        rdp_height: input.rdp_height,
        rdp_color_depth: input.rdp_color_depth,
        created_at: now,
        updated_at: now,
    };

    conn.execute(
        "INSERT INTO profiles (id, name, host, port, user, auth_type, password, profile_group, protocol, rdp_domain, rdp_width, rdp_height, rdp_color_depth, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            &profile.id,
            &profile.name,
            &profile.host,
            profile.port,
            &profile.user,
            &profile.auth_type,
            &db_password,
            &profile.profile_group,
            &profile.protocol,
            &profile.rdp_domain,
            &profile.rdp_width,
            &profile.rdp_height,
            &profile.rdp_color_depth,
            profile.created_at,
            profile.updated_at,
        ],
    )?;

    Ok(profile)
}

/// Get all profiles
pub fn list_profiles(conn: &Connection) -> Result<Vec<Profile>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, host, port, user, auth_type, password, profile_group, protocol, rdp_domain, rdp_width, rdp_height, rdp_color_depth, created_at, updated_at
         FROM profiles
         ORDER BY profile_group, name",
    )?;

    let profiles = stmt
        .query_map([], |row| {
            Ok(Profile {
                id: row.get(0)?,
                name: row.get(1)?,
                host: row.get(2)?,
                port: row.get(3)?,
                user: row.get(4)?,
                auth_type: row.get(5)?,
                password: row.get(6)?,
                profile_group: row.get(7)?,
                protocol: row.get(8)?,
                rdp_domain: row.get(9)?,
                rdp_width: row.get(10)?,
                rdp_height: row.get(11)?,
                rdp_color_depth: row.get(12)?,
                created_at: row.get(13)?,
                updated_at: row.get(14)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(profiles)
}

/// Get a profile by ID
pub fn get_profile(conn: &Connection, id: &str) -> Result<Option<Profile>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, host, port, user, auth_type, password, profile_group, protocol, rdp_domain, rdp_width, rdp_height, rdp_color_depth, created_at, updated_at
         FROM profiles
         WHERE id = ?1",
    )?;

    let profile = stmt
        .query_row([id], |row| {
            Ok(Profile {
                id: row.get(0)?,
                name: row.get(1)?,
                host: row.get(2)?,
                port: row.get(3)?,
                user: row.get(4)?,
                auth_type: row.get(5)?,
                password: row.get(6)?,
                profile_group: row.get(7)?,
                protocol: row.get(8)?,
                rdp_domain: row.get(9)?,
                rdp_width: row.get(10)?,
                rdp_height: row.get(11)?,
                rdp_color_depth: row.get(12)?,
                created_at: row.get(13)?,
                updated_at: row.get(14)?,
            })
        })
        .optional()?;

    Ok(profile)
}

/// Update a profile
pub fn update_profile(conn: &Connection, input: UpdateProfileInput) -> Result<Profile> {
    let now = chrono::Utc::now().timestamp();

    // First, get the existing profile
    let existing = get_profile(conn, &input.id)?
        .ok_or_else(|| rusqlite::Error::QueryReturnedNoRows)?;

    let updated = Profile {
        id: existing.id.clone(),
        name: input.name.unwrap_or(existing.name),
        host: input.host.unwrap_or(existing.host),
        port: input.port.unwrap_or(existing.port),
        user: input.user.unwrap_or(existing.user),
        auth_type: input.auth_type.unwrap_or(existing.auth_type),
        password: existing.password, // Keep existing password
        profile_group: input.profile_group.or(existing.profile_group),
        protocol: input.protocol.unwrap_or(existing.protocol),
        rdp_domain: input.rdp_domain.or(existing.rdp_domain),
        rdp_width: input.rdp_width.or(existing.rdp_width),
        rdp_height: input.rdp_height.or(existing.rdp_height),
        rdp_color_depth: input.rdp_color_depth.or(existing.rdp_color_depth),
        created_at: existing.created_at,
        updated_at: now,
    };

    conn.execute(
        "UPDATE profiles
         SET name = ?1, host = ?2, port = ?3, user = ?4, auth_type = ?5, profile_group = ?6, protocol = ?7, rdp_domain = ?8, rdp_width = ?9, rdp_height = ?10, rdp_color_depth = ?11, updated_at = ?12
         WHERE id = ?13",
        params![
            &updated.name,
            &updated.host,
            updated.port,
            &updated.user,
            &updated.auth_type,
            &updated.profile_group,
            &updated.protocol,
            &updated.rdp_domain,
            &updated.rdp_width,
            &updated.rdp_height,
            &updated.rdp_color_depth,
            updated.updated_at,
            &updated.id,
        ],
    )?;

    Ok(updated)
}

/// Delete a profile
pub fn delete_profile(conn: &Connection, id: &str) -> Result<()> {
    // Delete password from keychain first
    let _ = delete_password(id); // Ignore errors if password doesn't exist

    conn.execute("DELETE FROM profiles WHERE id = ?1", [id])?;
    Ok(())
}
