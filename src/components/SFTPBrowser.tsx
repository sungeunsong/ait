import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Folder,
  File,
  ArrowLeft,
  Home,
  RefreshCw,
  X,
  Download,
  Upload,
  Trash2,
  FolderPlus,
  Edit2,
  Check,
} from 'lucide-react';

interface FileInfo {
  name: string;
  path: string;
  size: number;
  is_dir: boolean;
  is_file: boolean;
  is_symlink: boolean;
  permissions: number;
  modified?: number;
}

interface SFTPBrowserProps {
  sessionId: string;
  profileId: string;
}

interface ServerProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  protocol: string;
}

export const SFTPBrowser: React.FC<SFTPBrowserProps> = ({ sessionId: _sessionId, profileId }) => {
  const [currentPath, setCurrentPath] = useState('/');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sftpSessionId, setSftpSessionId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<FileInfo | null>(null);
  const [renameName, setRenameName] = useState('');
  const [pathInput, setPathInput] = useState('');

  // Connect to SFTP server on mount
  useEffect(() => {
    const connectToSFTP = async () => {
      try {
        setConnecting(true);
        setError(null);

        // Get profile details
        const profile = await invoke<ServerProfile>('profile_get', { id: profileId });
        if (!profile) {
          throw new Error('Profile not found');
        }

        // Get password from keychain
        const password = await invoke<string | null>('profile_get_password', {
          profileId: profile.id,
        });

        if (!password) {
          throw new Error('Password not found. Please save password in profile settings.');
        }

        // Connect to SFTP
        const sftpId = await invoke<string>('sftp_connect', {
          host: profile.host,
          port: profile.port,
          user: profile.user,
          password,
        });

        setSftpSessionId(sftpId);
        console.log('[SFTP] Connected, session ID:', sftpId);
      } catch (err) {
        setError(String(err));
        console.error('[SFTP] Connection failed:', err);
      } finally {
        setConnecting(false);
      }
    };

    connectToSFTP();

    // Cleanup on unmount
    return () => {
      if (sftpSessionId) {
        invoke('sftp_close', { sessionId: sftpSessionId }).catch(console.error);
      }
    };
  }, [profileId]);

  useEffect(() => {
    if (sftpSessionId) {
      loadDirectory(currentPath);
    }
  }, [currentPath, sftpSessionId]);

  const loadDirectory = async (path: string) => {
    if (!sftpSessionId) return;

    setLoading(true);
    setError(null);
    try {
      const fileList = await invoke<FileInfo[]>('sftp_list_dir', {
        sessionId: sftpSessionId,
        path,
      });
      setFiles(fileList);
    } catch (err) {
      setError(String(err));
      console.error('Failed to load directory:', err);
    } finally {
      setLoading(false);
    }
  };

  const navigateToParent = () => {
    const parentPath = currentPath.split('/').slice(0, -1).join('/') || '/';
    setCurrentPath(parentPath);
  };

  const navigateToHome = () => {
    setCurrentPath('/root');
  };

  const handlePathInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const newPath = pathInput.trim();
      if (newPath) {
        setCurrentPath(newPath);
        setPathInput('');
        (e.target as HTMLInputElement).blur();
      }
    } else if (e.key === 'Escape') {
      setPathInput('');
      (e.target as HTMLInputElement).blur();
    }
  };

  const handleDoubleClick = (file: FileInfo) => {
    if (file.is_dir) {
      setCurrentPath(file.path);
    }
  };

  const formatSize = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const formatPermissions = (mode: number): string => {
    const perms = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
    const owner = perms[(mode >> 6) & 7];
    const group = perms[(mode >> 3) & 7];
    const other = perms[mode & 7];
    return `${owner}${group}${other}`;
  };

  // File selection handlers
  const toggleFileSelection = (filePath: string) => {
    setSelectedFiles((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  const clearSelection = () => {
    setSelectedFiles(new Set());
  };

  // Create new folder
  const handleCreateFolder = async () => {
    if (!sftpSessionId || !newFolderName.trim()) return;

    try {
      const newPath = `${currentPath}/${newFolderName}`.replace('//', '/');
      await invoke('sftp_mkdir', {
        sessionId: sftpSessionId,
        path: newPath,
      });
      setShowNewFolderModal(false);
      setNewFolderName('');
      loadDirectory(currentPath);
    } catch (err) {
      alert(`Failed to create folder: ${err}`);
    }
  };

  // Delete selected files
  const handleDelete = async () => {
    if (!sftpSessionId || selectedFiles.size === 0) return;

    if (!confirm(`Delete ${selectedFiles.size} item(s)?`)) return;

    try {
      for (const filePath of selectedFiles) {
        await invoke('sftp_delete', {
          sessionId: sftpSessionId,
          path: filePath,
        });
      }
      clearSelection();
      loadDirectory(currentPath);
    } catch (err) {
      alert(`Failed to delete: ${err}`);
    }
  };

  // Rename file/folder
  const handleRename = async () => {
    if (!sftpSessionId || !renameTarget || !renameName.trim()) return;

    try {
      const newPath = `${currentPath}/${renameName}`.replace('//', '/');
      await invoke('sftp_rename', {
        sessionId: sftpSessionId,
        oldPath: renameTarget.path,
        newPath,
      });
      setShowRenameModal(false);
      setRenameTarget(null);
      setRenameName('');
      loadDirectory(currentPath);
    } catch (err) {
      alert(`Failed to rename: ${err}`);
    }
  };

  // Download file
  const handleDownload = async (file: FileInfo) => {
    if (!sftpSessionId || file.is_dir) return;

    try {
      // Use Tauri dialog to select save location
      console.log('[SFTP] Starting download for:', file.name);
      const { save } = await import('@tauri-apps/plugin-dialog');
      const savePath = await save({
        defaultPath: file.name,
      });

      console.log('[SFTP] Selected save path:', savePath);
      if (!savePath) {
        console.log('[SFTP] Download cancelled by user');
        return;
      }

      await invoke('sftp_download', {
        sessionId: sftpSessionId,
        remotePath: file.path,
        localPath: savePath,
      });

      console.log('[SFTP] Download complete:', savePath);
      alert('Download complete!');
    } catch (err) {
      console.error('[SFTP] Download failed:', err);
      alert(`Download failed: ${err}`);
    }
  };

  // Upload file
  const handleUpload = async () => {
    if (!sftpSessionId) return;

    try {
      console.log('[SFTP] Opening file selection dialog...');
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        multiple: false,
      });

      console.log('[SFTP] Selected file:', selected);
      if (!selected) {
        console.log('[SFTP] Upload cancelled by user');
        return;
      }

      const fileName = selected.split('/').pop() || 'file';
      const remotePath = `${currentPath}/${fileName}`.replace('//', '/');

      console.log('[SFTP] Uploading to:', remotePath);
      await invoke('sftp_upload', {
        sessionId: sftpSessionId,
        localPath: selected,
        remotePath,
      });

      console.log('[SFTP] Upload complete');
      alert('Upload complete!');
      loadDirectory(currentPath);
    } catch (err) {
      console.error('[SFTP] Upload failed:', err);
      alert(`Upload failed: ${err}`);
    }
  };

  // Show connecting screen
  if (connecting) {
    return (
      <div className="flex h-full items-center justify-center bg-gray-950">
        <div className="text-center">
          <RefreshCw className="mx-auto mb-4 animate-spin text-blue-400" size={32} />
          <div className="text-gray-300">Connecting to SFTP server...</div>
          <div className="mt-2 text-sm text-gray-500">Establishing secure connection</div>
        </div>
      </div>
    );
  }

  // Show error screen if connection failed
  if (!sftpSessionId && error) {
    return (
      <div className="flex h-full items-center justify-center bg-gray-950">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-900/20 text-red-400">
            <X size={32} />
          </div>
          <div className="text-lg font-medium text-gray-200">Connection Failed</div>
          <div className="mt-2 text-sm text-gray-400">{error}</div>
          <div className="mt-4 text-xs text-gray-500">
            Please check your connection settings and try again
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-gray-950">
      {/* Toolbar */}
      <div className="flex items-center gap-2 border-b border-gray-800 bg-gray-900 px-4 py-3">
        {/* Navigation */}
        <button
          onClick={navigateToParent}
          disabled={currentPath === '/'}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-gray-200 disabled:opacity-30 disabled:hover:bg-transparent"
          title="Parent Directory"
        >
          <ArrowLeft size={18} />
        </button>
        <button
          onClick={navigateToHome}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-gray-200"
          title="Home Directory"
        >
          <Home size={18} />
        </button>
        <button
          onClick={() => loadDirectory(currentPath)}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-gray-200"
          title="Refresh"
        >
          <RefreshCw size={18} />
        </button>

        <div className="mx-2 h-6 w-px bg-gray-700" />

        {/* File Operations */}
        <button
          onClick={() => setShowNewFolderModal(true)}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-green-400"
          title="New Folder"
        >
          <FolderPlus size={18} />
        </button>
        <button
          onClick={handleUpload}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-blue-400"
          title="Upload File"
        >
          <Upload size={18} />
        </button>
        <button
          onClick={handleDelete}
          disabled={selectedFiles.size === 0}
          className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-red-400 disabled:opacity-30 disabled:hover:bg-gray-900"
          title="Delete Selected"
        >
          <Trash2 size={18} />
        </button>

        {/* Current Path - Editable */}
        <input
          type="text"
          value={pathInput || currentPath}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={handlePathInputKeyDown}
          onFocus={(e) => {
            setPathInput(currentPath);
            e.target.select();
          }}
          onBlur={() => setPathInput('')}
          placeholder="Enter path and press Enter..."
          className="ml-4 flex-1 rounded-lg border border-gray-700 bg-gray-800/50 px-3 py-1.5 text-sm text-gray-300 placeholder-gray-600 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none"
        />

        {/* Selection Info */}
        {selectedFiles.size > 0 && (
          <div className="text-sm text-gray-400">
            {selectedFiles.size} selected
          </div>
        )}
      </div>

      {/* File List */}
      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center py-12">
            <RefreshCw className="animate-spin text-gray-500" size={24} />
            <span className="ml-2 text-gray-500">Loading...</span>
          </div>
        )}

        {error && (
          <div className="m-4 rounded-lg border border-red-500/20 bg-red-900/20 px-4 py-3 text-sm text-red-300">
            <div className="font-medium">Error</div>
            <div className="mt-1 text-xs text-red-400">{error}</div>
          </div>
        )}

        {!loading && !error && files.length === 0 && (
          <div className="py-12 text-center text-gray-500">
            Empty directory
          </div>
        )}

        {!loading && !error && files.length > 0 && (
          <table className="w-full">
            <thead className="border-b border-gray-800 bg-gray-900/50 text-xs font-medium text-gray-400">
              <tr>
                <th className="w-12 px-4 py-2"></th>
                <th className="px-4 py-2 text-left">Name</th>
                <th className="px-4 py-2 text-right">Size</th>
                <th className="px-4 py-2 text-left">Permissions</th>
                <th className="px-4 py-2 text-left">Modified</th>
                <th className="w-32 px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {files.map((file, index) => (
                <tr
                  key={index}
                  className={`border-b border-gray-800/50 transition-colors hover:bg-gray-800/30 ${
                    selectedFiles.has(file.path) ? 'bg-blue-900/20' : ''
                  }`}
                >
                  <td className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={selectedFiles.has(file.path)}
                      onChange={() => toggleFileSelection(file.path)}
                      className="h-4 w-4 rounded border-gray-600 bg-gray-800 text-blue-500 focus:ring-2 focus:ring-blue-500/20"
                    />
                  </td>
                  <td
                    className="px-4 py-2.5 cursor-pointer"
                    onDoubleClick={() => handleDoubleClick(file)}
                  >
                    <div className="flex items-center gap-2">
                      {file.is_dir ? (
                        <Folder size={16} className="text-blue-400" />
                      ) : (
                        <File size={16} className="text-gray-400" />
                      )}
                      <span className={`text-sm ${file.is_dir ? 'text-blue-300 font-medium' : 'text-gray-300'}`}>
                        {file.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right text-sm text-gray-400">
                    {file.is_file ? formatSize(file.size) : '-'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-500">
                    {formatPermissions(file.permissions)}
                  </td>
                  <td className="px-4 py-2.5 text-sm text-gray-500">
                    {file.modified
                      ? new Date(file.modified * 1000).toLocaleString()
                      : '-'}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      {file.is_file && (
                        <button
                          onClick={() => handleDownload(file)}
                          className="rounded p-1.5 text-gray-400 transition-colors hover:bg-gray-700 hover:text-blue-400"
                          title="Download"
                        >
                          <Download size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setRenameTarget(file);
                          setRenameName(file.name);
                          setShowRenameModal(true);
                        }}
                        className="rounded p-1.5 text-gray-400 transition-colors hover:bg-gray-700 hover:text-yellow-400"
                        title="Rename"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={async () => {
                          if (confirm(`Delete ${file.name}?`)) {
                            try {
                              await invoke('sftp_delete', {
                                sessionId: sftpSessionId,
                                path: file.path,
                              });
                              loadDirectory(currentPath);
                            } catch (err) {
                              alert(`Failed to delete: ${err}`);
                            }
                          }
                        }}
                        className="rounded p-1.5 text-gray-400 transition-colors hover:bg-gray-700 hover:text-red-400"
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Status Bar */}
      <div className="border-t border-gray-800 bg-gray-900 px-4 py-2 text-xs text-gray-500">
        {files.length} items
        {selectedFiles.size > 0 && ` • ${selectedFiles.size} selected`}
      </div>

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-gray-800/50 bg-gradient-to-b from-gray-900 to-gray-950 p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-gray-100">Create New Folder</h3>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
              placeholder="Folder name"
              className="mt-4 w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              autoFocus
            />
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowNewFolderModal(false);
                  setNewFolderName('');
                }}
                className="rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2 text-sm font-medium text-gray-300 transition-colors hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateFolder}
                disabled={!newFolderName.trim()}
                className="rounded-lg bg-gradient-to-r from-green-600 to-green-500 px-4 py-2 text-sm font-medium text-white shadow-lg transition-all hover:from-green-500 hover:to-green-400 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-2">
                  <FolderPlus size={16} />
                  Create
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {showRenameModal && renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-gray-800/50 bg-gradient-to-b from-gray-900 to-gray-950 p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-gray-100">Rename</h3>
            <p className="mt-1 text-sm text-gray-400">
              {renameTarget.is_dir ? 'Folder' : 'File'}: {renameTarget.name}
            </p>
            <input
              type="text"
              value={renameName}
              onChange={(e) => setRenameName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRename()}
              placeholder="New name"
              className="mt-4 w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              autoFocus
            />
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowRenameModal(false);
                  setRenameTarget(null);
                  setRenameName('');
                }}
                className="rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2 text-sm font-medium text-gray-300 transition-colors hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleRename}
                disabled={!renameName.trim()}
                className="rounded-lg bg-gradient-to-r from-yellow-600 to-yellow-500 px-4 py-2 text-sm font-medium text-white shadow-lg transition-all hover:from-yellow-500 hover:to-yellow-400 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-2">
                  <Check size={16} />
                  Rename
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
