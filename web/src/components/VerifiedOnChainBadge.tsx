import React from "react";

interface Props {
  onchainStatus: "none" | "pending" | "registered" | "failed";
  className?: string;
}

const STATUS_CONFIG = {
  none: {
    label: "Not on-chain",
    className:
      "bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700",
    icon: "○",
  },
  pending: {
    label: "Registration pending",
    className:
      "bg-yellow-100 text-yellow-700 border-yellow-200 dark:bg-yellow-900/40 dark:text-yellow-400 dark:border-yellow-800",
    icon: "⏳",
  },
  registered: {
    label: "Verified on-chain",
    className:
      "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/40 dark:text-green-400 dark:border-green-800",
    icon: "✓",
  },
  failed: {
    label: "Registration failed",
    className:
      "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/40 dark:text-red-400 dark:border-red-800",
    icon: "✗",
  },
} as const;

export function VerifiedOnChainBadge({ onchainStatus, className = "" }: Props) {
  const config = STATUS_CONFIG[onchainStatus];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium ${config.className} ${className}`}
      title={config.label}
    >
      <span className="text-sm">{config.icon}</span>
      {config.label}
    </span>
  );
}
