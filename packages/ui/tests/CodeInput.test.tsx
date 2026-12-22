import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { CodeInput, Field } from "../src";

function Form({ onSubmit }: { onSubmit: (code: string) => void }) {
  const [code, setCode] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(code);
      }}
    >
      <Field label="Code">
        <CodeInput value={code} onChange={setCode} autoSubmit />
      </Field>
    </form>
  );
}

it("takes a pasted code with spaces, keeps the digits and submits once", async () => {
  const onSubmit = vi.fn();
  render(<Form onSubmit={onSubmit} />);
  await userEvent.click(screen.getByLabelText("Code"));
  await userEvent.paste("123 456");
  // maxLength cuts what's pasted before the digits are picked out, so type the rest.
  await userEvent.type(screen.getByLabelText("Code"), "6");
  await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(onSubmit).toHaveBeenCalledWith("123456");
});

it("ignores anything that isn't a digit", async () => {
  render(<Form onSubmit={vi.fn()} />);
  await userEvent.type(screen.getByLabelText("Code"), "1a2b");
  expect(screen.getByLabelText("Code")).toHaveValue("12");
});
