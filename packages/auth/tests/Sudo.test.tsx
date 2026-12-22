import { fakeApi, refuse, reply, signedInSession } from "@hungernet/testing";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { AppProviders, SudoCancelledError, useAuth, useSudo } from "../src";

function DeleteButton() {
  const { client, user } = useAuth();
  const { withSudo } = useSudo();
  const [outcome, setOutcome] = useState("");
  const run = async () => {
    try {
      await withSudo(() => client.delete("/things/1"), "Deleting a thing is a sensitive action.");
      setOutcome("deleted");
    } catch (cause) {
      setOutcome(cause instanceof SudoCancelledError ? "cancelled" : "failed");
    }
  };
  return (
    <>
      {user && <button onClick={() => void run()}>Delete</button>}
      <output>{outcome}</output>
    </>
  );
}

function setup(status: Record<string, unknown>, onConfirm: (body: Record<string, unknown>) => unknown) {
  let confirmed = false;
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /auth/sudo": { active: false, expires_at: null, mfa_required: false, ...status },
    "POST /auth/sudo": ({ body }: { body: Record<string, unknown> }) => {
      const answer = onConfirm(body);
      confirmed = (answer as { active?: boolean }).active === true;
      return answer;
    },
    "POST /auth/sudo/email-code": { email: "s•••@example.com" },
    "DELETE /things/1": () => (confirmed ? reply(204) : refuse(403, "sudo_required", "Confirm it's you")),
  });
  render(
    <AppProviders app="account" platform>
      <DeleteButton />
    </AppProviders>,
  );
  return api;
}
const granted = { active: true, expires_at: "2030-01-01T00:00:00Z", mfa_required: false };

describe("Sudo Mode", () => {
  it("asks for the password, then retries the action", async () => {
    const api = setup({ password_required: true }, () => granted);
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Deleting a thing is a sensitive action/)).toBeInTheDocument();
    await userEvent.type(await screen.findByLabelText("Password"), "correct horse{Enter}");
    expect(await screen.findByText("deleted")).toBeInTheDocument();
    expect(api.sent("POST /auth/sudo")).toEqual([{ password: "correct horse" }]);
    expect(api.sent("DELETE /things/1")).toHaveLength(2);
  });

  it("asks for a second factor too, and accepts a recovery code", async () => {
    const api = setup({ password_required: true, mfa_required: true }, (body) =>
      body.recovery_code ? granted : { active: false, expires_at: null, mfa_required: true },
    );
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.type(await screen.findByLabelText("Password"), "pw{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: /Use a recovery code/ }));
    await userEvent.type(screen.getByLabelText("Recovery code"), "abcde-fghij");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("deleted")).toBeInTheDocument();
    expect(api.sent("POST /auth/sudo").at(-1)).toEqual({ password: "pw", recovery_code: "abcde-fghij" });
  });

  it("emails a code to accounts without a password", async () => {
    const api = setup({ password_required: false, email_code_available: true }, () => granted);
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Email me a code" }));
    await userEvent.type(await screen.findByLabelText("Code from the email"), "123456");
    expect(await screen.findByText("deleted")).toBeInTheDocument();
    expect(api.sent("POST /auth/sudo")).toEqual([{ email_code: "123456" }]);
  });

  it("shows why a password was refused and doesn't run the action", async () => {
    const api = setup({ password_required: true }, () => refuse(403, "invalid_credentials", "That password isn't right."));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.type(await screen.findByLabelText("Password"), "wrong{Enter}");
    expect(await screen.findByText("That password isn't right.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("cancelled")).toBeInTheDocument();
    expect(api.sent("DELETE /things/1")).toHaveLength(1);
  });
});
