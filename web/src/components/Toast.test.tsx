import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toast, ToastRegion } from "./Toast.js";

describe("Toast (#1424)", () => {
  it("renders messages inside an aria-live polite region", () => {
    render(
      <ToastRegion>
        <Toast message="Link copied" onDismiss={vi.fn()} />
      </ToastRegion>,
    );

    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("Link copied");
    expect(region.querySelectorAll("[aria-live]")).toHaveLength(0);
  });

  it("keeps the live region mounted when no toast is shown", () => {
    render(<ToastRegion />);

    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
  });
});
