import { expect, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const API = "http://localhost:8100";
export const ACCOUNT = "http://localhost:4174";
export const ADMIN = "http://localhost:4173";
export const HUB = "http://localhost:4181";
export const VIGIL = "http://localhost:4184";
export const STATE_DIR = fileURLToPath(new URL("../.state", import.meta.url));
export const SUPERUSER = { username: "boss", password: "granite otter parade! 57" };

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** The newest message to someone whose subject matches, once the API has sent it. */
export async function mailTo(address: string, subject: RegExp): Promise<Mail> {
  const folder = join(STATE_DIR, "mail");
  let found: Mail | undefined;
  await expect
    .poll(
      () => {
        const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json")) : [];
        found = files
          .sort()
          .reverse()
          .map((name) => {
            try {
              return JSON.parse(readFileSync(join(folder, name), "utf8")) as Mail;
            } catch {
              return undefined; // still being written
            }
          })
          .find((mail) => mail?.to === address && subject.test(mail.subject));
        return found !== undefined;
      },
      { message: `an email to ${address} about ${subject}`, timeout: 20_000 },
    )
    .toBe(true);
  return found as Mail;
}

export function linkIn(mail: Mail): string {
  const link = mail.text.match(/https?:\/\/\S+#token=\S+/)?.[0];
  if (!link) throw new Error(`No link in "${mail.subject}":\n${mail.text}`);
  return link;
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** What an authenticator app shows. Each code works once, so `step` can ask for the next one. */
export function totp(secret: string, step = 0): string {
  const bits = [...secret.replace(/=+$/, "").toUpperCase()].map((char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export async function register(page: Page, person: { email: string; name: string; password: string }) {
  await page.goto(`${ACCOUNT}/signin`);
  await page.getByRole("radio", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Display name").fill(person.name);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("checkbox").click();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
}

export async function signIn(page: Page, who: string, password: string) {
  await page.getByLabel("Email or username").fill(who);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export async function signOutEverywhere(page: Page) {
  await page.context().clearCookies();
}
