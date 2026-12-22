import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { UIProvider, useConfirm } from "../src/Provider";

const answers: Array<[string, boolean]> = [];

function Page() {
  const confirm = useConfirm();
  const ask = async (title: string) => answers.push([title, await confirm({ title, confirmLabel: "Yes" })]);
  return (
    <>
      <button onClick={() => void ask("Hide it?")}>Hide</button>
      <button onClick={() => void ask("Delete it?")}>Delete</button>
    </>
  );
}

const yes = async () => userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Yes" }));

it("a question asked right after another one stays until it's answered", async () => {
  render(
    <UIProvider>
      <Page />
    </UIProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Hide" }));
  await yes();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  // Long enough for the first one to be cleaned up.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(screen.getByRole("dialog", { name: "Delete it?" })).toBeInTheDocument();
  await yes();
  await waitFor(() => expect(answers).toEqual([["Hide it?", true], ["Delete it?", true]]));
});
