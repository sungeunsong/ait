import React, { useState } from "react";
import { X } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [formData, setFormData] = useState({
    name: "",
    host: "",
    port: "22",
    user: "",
    password: "",
    profile_group: "Default",
    protocol: "ssh", // Default protocol
    // RDP-specific fields
    rdp_domain: "",
    rdp_width: "1920",
    rdp_height: "1080",
    rdp_color_depth: "24",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await invoke("profile_create", {
        input: {
          name: formData.name,
          host: formData.host,
          port: parseInt(formData.port),
          user: formData.user,
          auth_type: "password",
          password: formData.password || null,
          profile_group: formData.profile_group || null,
          protocol: formData.protocol,
          // RDP-specific fields (null if not RDP)
          rdp_domain: formData.protocol === "rdp" ? formData.rdp_domain || null : null,
          rdp_width: formData.protocol === "rdp" ? parseInt(formData.rdp_width) : null,
          rdp_height: formData.protocol === "rdp" ? parseInt(formData.rdp_height) : null,
          rdp_color_depth: formData.protocol === "rdp" ? parseInt(formData.rdp_color_depth) : null,
        },
      });

      // Reset form
      setFormData({
        name: "",
        host: "",
        port: "22",
        user: "",
        password: "",
        profile_group: "Default",
        protocol: "ssh",
        rdp_domain: "",
        rdp_width: "1920",
        rdp_height: "1080",
        rdp_color_depth: "24",
      });

      onSuccess();
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-gray-800/50 bg-gradient-to-b from-gray-900 to-gray-950 p-6 shadow-2xl">
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-100">
              Add New Connection
            </h2>
            <p className="mt-1 text-sm text-gray-400">
              {formData.protocol === "ssh"
                ? "Configure your SSH terminal connection"
                : formData.protocol === "sftp"
                ? "Configure your SFTP file transfer connection"
                : "Configure your RDP remote desktop connection"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-800 hover:text-gray-200"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">Name</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              required
              placeholder="Production Server"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">Protocol</label>
            <select
              value={formData.protocol}
              onChange={(e) => {
                const newProtocol = e.target.value;
                setFormData({
                  ...formData,
                  protocol: newProtocol,
                  // Auto-adjust port based on protocol
                  port: newProtocol === "ssh" || newProtocol === "sftp" ? "22" : newProtocol === "rdp" ? "3389" : formData.port
                });
              }}
              className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              required
            >
              <option value="ssh">🔧 SSH Terminal</option>
              <option value="sftp">📁 SFTP File Transfer</option>
              <option value="rdp">🖥️ RDP Remote Desktop</option>
            </select>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">Host</label>
            <input
              type="text"
              value={formData.host}
              onChange={(e) =>
                setFormData({ ...formData, host: e.target.value })
              }
              className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              required
              placeholder="192.168.1.100"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-300">Port</label>
              <input
                type="number"
                value={formData.port}
                onChange={(e) =>
                  setFormData({ ...formData, port: e.target.value })
                }
                className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                required
                min="1"
                max="65535"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-gray-300">User</label>
              <input
                type="text"
                value={formData.user}
                onChange={(e) =>
                  setFormData({ ...formData, user: e.target.value })
                }
                className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                required
                placeholder="root"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">
              Password
            </label>
            <input
              type="password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              placeholder="Optional - stored securely"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">Group</label>
            <input
              type="text"
              value={formData.profile_group}
              onChange={(e) =>
                setFormData({ ...formData, profile_group: e.target.value })
              }
              className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              placeholder="Production, Development, etc."
            />
          </div>

          {/* RDP-specific fields */}
          {formData.protocol === "rdp" && (
            <>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">
                  Domain <span className="text-gray-500">(optional)</span>
                </label>
                <input
                  type="text"
                  value={formData.rdp_domain}
                  onChange={(e) =>
                    setFormData({ ...formData, rdp_domain: e.target.value })
                  }
                  className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  placeholder="WORKGROUP or domain.local"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-300">Width</label>
                  <input
                    type="number"
                    value={formData.rdp_width}
                    onChange={(e) =>
                      setFormData({ ...formData, rdp_width: e.target.value })
                    }
                    className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    min="800"
                    max="7680"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-300">Height</label>
                  <input
                    type="number"
                    value={formData.rdp_height}
                    onChange={(e) =>
                      setFormData({ ...formData, rdp_height: e.target.value })
                    }
                    className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    min="600"
                    max="4320"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">Color Depth</label>
                <select
                  value={formData.rdp_color_depth}
                  onChange={(e) =>
                    setFormData({ ...formData, rdp_color_depth: e.target.value })
                  }
                  className="w-full rounded-lg border border-gray-700 bg-gray-800/50 px-4 py-2.5 text-sm text-gray-100 transition-colors focus:border-blue-500 focus:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="16">16-bit (High Color)</option>
                  <option value="24">24-bit (True Color)</option>
                  <option value="32">32-bit (Highest Quality)</option>
                </select>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/20 bg-red-900/20 px-4 py-3 text-sm text-red-300">
              <div className="font-medium">Error</div>
              <div className="mt-1 text-xs text-red-400">{error}</div>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-700 bg-gray-800/50 px-5 py-2.5 text-sm font-medium text-gray-300 transition-colors hover:bg-gray-800 hover:text-gray-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-gradient-to-r from-blue-600 to-blue-500 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-blue-600/20 transition-all hover:from-blue-500 hover:to-blue-400 hover:shadow-blue-500/30 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? "Creating..." : "Create Connection"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
