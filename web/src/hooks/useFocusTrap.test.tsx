import React, { useRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect } from "vitest";
import { useFocusTrap } from "./useFocusTrap.js";

function Trap({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  return (
    <div ref={ref} role="dialog" tabIndex={-1}>
      <button onClick={onClose}>First</button>
      <button onClick={onClose}>Last</button>
    </div>
  );
}

describe("useFocusTrap", () => {
  it("wraps tab focus inside the dialog and restores focus on close", async () => {
    const user = userEvent.setup();
    const Trigger = () => {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && <Trap onClose={() => setOpen(false)} />}
        </div>
      );
    };

    render(<Trigger />);
    const trigger = screen.getByRole("button", { name: "Open" });
    trigger.focus();
    await user.click(trigger);

    const first = screen.getByRole("button", { name: "First" });
    const last = screen.getByRole("button", { name: "Last" });
    expect(document.activeElement).toBe(first);

    await user.tab();
    expect(document.activeElement).toBe(last);

    await user.tab();
    expect(document.activeElement).toBe(first);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);

    await user.click(last);
    expect(document.activeElement).toBe(trigger);
  });
});
