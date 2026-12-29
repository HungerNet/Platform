import { Button, Callout, FAQ_ANSWER, FAQ_PAGE, FAQ_QUESTION, PageHeader, usePageTitle } from "@hungernet/ui";
import { Bug, Link2, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DataFolder, useLinkedPart } from "../components";
import { PROBLEM_URL } from "../report";
import { EDITIONS, REPO_URL } from "../vigil";
import { PAGES } from "../sitePages";

interface Question {
  /** The part after # in a link to it, so it must not change. */
  id: string;
  question: string;
  answer: ReactNode;
}

const TOPICS: Array<{ title: string; questions: Question[] }> = [
  {
    title: "Choosing",
    questions: [
      {
        id: "which",
        question: "Do I need Vigil Inject or Vigil Mod?",
        answer: (
          <p>
            One of them; in the game they do the same. Vigil Mod is a file for your mods folder, so it needs a mod loader. Vigil Inject is a program that
            connects to the game while it runs, with or without mods. Both run on Windows, Linux and macOS. The <Link to="/download">download page</Link> says which one fits your computer.
          </p>
        ),
      },
      {
        id: "both",
        question: "Can I have both?",
        answer: <p>Yes. Vigil starts only once in a game.</p>,
      },
      {
        id: "supported",
        question: "Does it work with my version and client?",
        answer: (
          <p>
            Search for your setup under <Link to="/compatibility">Compatibility</Link>. The list says what is supported, how well each combination was
            tested and what is planned.
          </p>
        ),
      },
      {
        id: "hypixel",
        question: "Is Vigil allowed on Hypixel?",
        answer: (
          <p>
            Hypixel decides that, not we: Vigil isn't affiliated with Hypixel or approved by it. Read <a href="https://hypixel.net/rules">its rules</a>{" "}
            before you use any modification there. Auto GLHF, Auto GG, Auto Who and, in 1.8.9, Fast Buy act in the game for you, by sending a message, a command or a
            click; all are off until you turn them on.
          </p>
        ),
      },
    ],
  },
  {
    title: "Installing",
    questions: [
      {
        id: "unknown-publisher",
        question: "Why does Windows say “Unknown publisher”?",
        answer: (
          <p>
            Because Vigil's files carry no Windows signature. Compare your download with the release's <code className="hn-kbd">SHA256SUMS</code> to know that
            it's the real file. <Link to="/antivirus#step-3-the-first-start">What to click, and how to check the file</Link>.
          </p>
        ),
      },
      {
        id: "macos",
        question: "macOS doesn't let me open Vigil Inject",
        answer: (
          <p>
            It refuses the first time, because Vigil is not registered with Apple. Open System Settings → Privacy &amp; Security, choose{" "}
            <strong>Open Anyway</strong>, and open Vigil again. Compare your download with{" "}
            <code className="hn-kbd">SHA256SUMS</code> before you do.
          </p>
        ),
      },
      {
        id: "antivirus",
        question: "My antivirus warns about Vigil. Is that normal?",
        answer: (
          <p>
            It can happen with Vigil Inject, because it loads itself into the game's process, and some products flag any program that does. First make sure
            that your file came from <Link to="/download">this site</Link> or Vigil's GitHub releases, and compare it with{" "}
            <code className="hn-kbd">SHA256SUMS</code>. <Link to="/antivirus">Antivirus and download warnings</Link> says what to do, screen by screen,
            and <Link to="/privacy">Privacy &amp; trust</Link> lists everything it does on your computer. If you'd rather not inject anything, take Vigil Mod.
          </p>
        ),
      },
      {
        id: "admin",
        question: "Does Vigil need administrator rights?",
        answer: <p>No, neither edition does. If something that calls itself Vigil asks for them, don't run it.</p>,
      },
      {
        id: "update",
        question: "How do I update?",
        answer: (
          <p>
            Vigil Inject on Windows: choose <strong>Update</strong> when it tells you about a new version. On Linux and macOS, download the new version and run
            it; if your launcher starts Vigil, run it once with <code className="hn-kbd">--install</code>. Vigil Mod: Settings → About gets the new version. In
            each case it starts with your next game. From 1.0-dev.66 or older, <Link to="/download">download the new version</Link> yourself once: those versions
            take an alpha for older than themselves and don't offer it.
          </p>
        ),
      },
      {
        id: "remove",
        question: "How do I remove it?",
        answer: (
          <ul>
            <li>
              Vigil Inject on Windows: use Windows' list of apps or the icon beside the clock; it asks whether settings, records and history go too.
            </li>
            <li>
              Vigil Inject on Linux and macOS: if you wrote Vigil's line into your launcher, <strong>take that out first</strong>, or the game no longer starts.
              Then use the menu of Vigil's icon, or on Linux a right click on Vigil in the applications menu.
            </li>
            <li>Vigil Mod: delete its file from the mods folder, and Vigil's folder if you want nothing left.</li>
          </ul>
        ),
      },
    ],
  },
  {
    title: "In the game",
    questions: [
      {
        id: "open",
        question: "How do I open Vigil?",
        answer: (
          <p>
            Press <kbd className="hn-kbd">Right Shift</kbd>, which you can change, or type <code className="hn-kbd">/vigil</code> in the chat.
          </p>
        ),
      },
      {
        id: "inject-nothing",
        question: "Vigil Inject doesn't connect to my game",
        answer: (
          <ul>
            <li>
              Its window says what it waits for. If it names a game that it doesn't know, that version isn't supported:{" "}
              <Link to="/compatibility?edition=inject">see which are</Link>.
            </li>
            <li>“Restart the game” means that another Vigil is or was in this game. Close Minecraft and start it again.</li>
            <li>
              An installed Vigil waits beside the clock, on macOS in the menu bar. If its icon isn't there, start Vigil from the Start menu or your
              applications. (GNOME shows the icon only with an extension, <Link to="/install?system=linux">AppIndicator</Link>.) A game that it already tried is only tried
              again when you open its window.
            </li>
            <li>
              On Linux and macOS, Lunar Client lets Vigil in only through its launcher:{" "}
              <Link to="/install?system=linux">how to set that up</Link>.
            </li>
          </ul>
        ),
      },
      {
        id: "mod-nothing",
        question: "Vigil Mod doesn't appear in my game",
        answer: (
          <ul>
            <li>
              Check that your version, loader and system are <Link to="/compatibility?edition=mod">supported</Link>.
            </li>
            <li>
              The file belongs in the folder <code className="hn-kbd">mods</code> of the game that you start. Some launchers have one for every profile.
            </li>
            <li>
              Look for a line that begins with <code className="hn-kbd">[Vigil]</code> in the game's log. It says why Vigil didn't start.
            </li>
          </ul>
        ),
      },
      {
        id: "no-alerts",
        question: "Why do I get no alerts?",
        answer: (
          <p>
            Vigil speaks up only when it has enough evidence, so a quiet match is normal. Checks in beta collect evidence, but alert
            only while “Beta checks” is on, in the side bar of Vigil's menu. In Minecraft 1.8.9 these are LegitScaff, FakeLag, Nuker, SafeWalk and Throwpot; in
            1.21.11 and later, all of them. <Link to="/checks">What each check looks for</Link>.
          </p>
        ),
      },
      {
        id: "wrong",
        question: "Vigil suspects somebody who doesn't cheat",
        answer: (
          <p>
            Open the player and look at the evidence: every observation shows what was expected and what was measured. A detection is a reason to look closer,
            not proof. You can exempt a player so that Vigil never judges them, and please <a href="#report">report it</a>.
          </p>
        ),
      },
    ],
  },
  {
    title: "Privacy",
    questions: [
      {
        id: "discord",
        question: "Can my Discord profile show Vigil, and why doesn't it?",
        answer: (
          <p>
            Yes, if you switch on <strong>Settings → Data → Show Vigil on Discord</strong> and the Discord app runs on the same computer. A launcher or another
            mod that shows itself there can hide Vigil. The button “Get Vigil” is only shown to others, not on your own profile.{" "}
            <Link to="/privacy#discord">What Discord is told</Link>.
          </p>
        ),
      },
      {
        id: "data",
        question: "What does Vigil send, and to whom?",
        answer: (
          <p>
            Nothing to us, and nothing about you unless you turn on a denicker. <Link to="/privacy">Privacy &amp; trust</Link> lists every request and how to
            switch it off.
          </p>
        ),
      },
      {
        id: "folder",
        question: "Where are my settings and records?",
        answer: (
          <p>
            On your computer, in <DataFolder />. Both editions use the same folder.
          </p>
        ),
      },
      {
        id: "account",
        question: "Do I need an account?",
        answer: <p>No. The app has none and never asks for one. Signing in on this website is optional.</p>,
      },
    ],
  },
];

export function Help() {
  usePageTitle(PAGES["/help"].title);
  useLinkedPart();
  return (
    <div className="hn-container hn-container--narrow vg-page" {...FAQ_PAGE}>
      <PageHeader
        title="Help"
        description={
          <>
            Answers to what comes up most. For a first start, follow the <Link to="/install">install guide</Link>.
          </>
        }
      />
      {TOPICS.map((topic) => (
        <section key={topic.title} className="vg-faq" aria-label={topic.title}>
          <h2>{topic.title}</h2>
          {topic.questions.map(({ id, question, answer }) => (
            <details key={id} id={id} {...FAQ_QUESTION}>
              <summary>
                <h3 itemProp="name">{question}</h3>
                <Plus aria-hidden="true" />
              </summary>
              <div {...FAQ_ANSWER}>
                <div itemProp="text">{answer}</div>
                <Link className="vg-faq-link" to={`#${id}`} replace>
                  <Link2 aria-hidden="true" /> Link to this answer
                </Link>
              </div>
            </details>
          ))}
        </section>
      ))}

      <section id="report" className="vg-faq" aria-labelledby="report-title">
        <h2 id="report-title">Report a problem</h2>
        <p className="hn-muted">
          Open an issue on GitHub; the form already asks for what helps. The most useful part is the diagnostics report: in Vigil, open Status → Diagnostics →
          Copy report. It holds no player names.
        </p>
        <p className="hn-muted">
          Found a security problem? Please <a href={`${REPO_URL}/security/advisories/new`}>report it privately</a> instead, so that it can be fixed first.
        </p>
        <Callout tone="warning" title="Issues are public">
          Vigil's logs, traces and tapes hold player names, and tapes also chat and server addresses. Look into a file before you attach it.
        </Callout>
        <div className="hn-cluster">
          <Button asChild variant="primary" leadingIcon={<Bug />}>
            <a href={PROBLEM_URL}>Report a problem</a>
          </Button>
          <Button asChild variant="ghost">
            <a href={`${REPO_URL}/issues`}>See what's known</a>
          </Button>
        </div>
        <p className="hn-hint">
          Tried a setup that nobody has tested? Open it under <Link to="/compatibility?status=untested">Compatibility</Link> and choose “Report a result”.
          Tell us how {EDITIONS.inject.name} or {EDITIONS.mod.name} did, also when all went well.
        </p>
      </section>
    </div>
  );
}
