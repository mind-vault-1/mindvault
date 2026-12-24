import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Leaderboard } from "./Leaderboard.js";
import { fetchLeaderboard } from "../api/resources.js";

vi.mock("../api/resources.js", () => ({
  fetchLeaderboard: vi.fn(),
}));

describe("Leaderboard (#1422)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a skeleton instead of an empty table while loading", () => {
    vi.mocked(fetchLeaderboard).mockImplementation(() => new Promise(() => {}));

    const { container } = render(<Leaderboard />);

    expect(screen.getByRole("status", { name: /loading leaderboard/i })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("replaces the skeleton with the leaderboard rows once loaded", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue([
      {
        id: "p1",
        name: "Alice",
        walletAddress: "GALICE0000000000000000000000000000000000000000000000",
        joinedAt: "2026-01-01T00:00:00.000Z",
        totalResources: 3,
        listedResources: 2,
        verifiedResources: 2,
        totalSales: 12,
        totalEarned: "4.5",
      },
    ]);

    const { container } = render(<Leaderboard />);

    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
    expect(screen.queryByRole("status", { name: /loading leaderboard/i })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(0);
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });
});
