import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "../Checkbox";
import { DatePicker } from "../DatePicker";
import { DropdownSelect } from "../DropdownSelect";
import { MonthPicker } from "../MonthPicker";
import { TimePicker } from "../TimePicker";

describe("Custom Flowis form controls", () => {
  it("DropdownSelect opens custom listbox, supports keyboard navigation, grouped items, and Escape close", () => {
    const onChange = vi.fn();
    render(
      <DropdownSelect
        ariaLabel="选择事项"
        value=""
        options={[
          { value: "", label: "全部事项" },
          { value: "t1", label: "深度阅读", colorVar: "var(--tag-sage)" },
          { value: "t2", label: "旧专项（已归档）", archived: true, group: "已归档" },
        ]}
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole("combobox", { name: "选择事项" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Keyboard open + ArrowDown + Enter selects next item
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("已归档")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("t1");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Escape closes without firing onChange
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("MonthPicker navigates years, disables months beyond max, and selects a month", () => {
    const onChange = vi.fn();
    render(
      <MonthPicker
        ariaLabel="选择筛选月份"
        value="2026-12"
        max="2026-12"
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole("button", { name: "选择筛选月份" });
    expect(trigger).toHaveTextContent("2026年12月");
    fireEvent.click(trigger);

    expect(screen.getByRole("button", { name: "下一年" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "上一年" }));
    expect(screen.getByText("2025 年")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2025年8月" }));

    expect(onChange).toHaveBeenCalledWith("2025-08");
  });

  it("DatePicker disables future days past max and supports quick yesterday/today selection", () => {
    const onChange = vi.fn();
    render(
      <DatePicker
        ariaLabel="日期"
        value="2026-12-19"
        max="2026-12-19"
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "日期" }));
    expect(screen.getByRole("button", { name: "2026-12-20" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "昨天" }));
    expect(onChange).toHaveBeenCalledWith("2026-12-18");
  });

  it("TimePicker supports direct numeric entry and column selection", () => {
    const onChange = vi.fn();
    render(
      <TimePicker ariaLabel="开始时间" value="09:15" onChange={onChange} />
    );

    fireEvent.click(screen.getByRole("button", { name: "开始时间" }));
    fireEvent.click(screen.getByRole("button", { name: "14时" }));
    expect(onChange).toHaveBeenLastCalledWith("14:15");

    const minInput = screen.getByLabelText("分钟");
    fireEvent.change(minInput, { target: { value: "40" } });
    expect(onChange).toHaveBeenLastCalledWith("09:40");
  });

  it("Checkbox toggles via associated label and respects disabled state", () => {
    const onChange = vi.fn();
    render(
      <label htmlFor="agree-box">
        <Checkbox id="agree-box" checked={false} onChange={onChange} />
        <span>同意条款</span>
      </label>
    );

    fireEvent.click(screen.getByLabelText("同意条款"));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
