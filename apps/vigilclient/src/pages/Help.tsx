import { Button, Callout, FAQ_ANSWER, FAQ_PAGE, FAQ_QUESTION, PageHeader, usePageTitle } from "@hungernet/ui";
import { Bug, Link2, Plus } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { DataFolder } from "../components";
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
            before you use any modification there. Auto Who and Fast Buy act in the game for you, by sending a command or a click; both are off until you turn
            them on.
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
            it's the real file; the <Link to="/download">download page</Link> has the command.
          </p>
        ),
      },
      {
        id: "macos",
        question: "macOS doesn't let me open Vigil Inject",
        answer: (
          <p>
            It refuses the first time, because Vigil is not registered with Apple. Open System Settings → Privacy &amp; Security, choose{" "}
            <strong>Open Anyway</strong>, and open <code className="hn-kbd">vigil-inject</code> again. Compare your download with{" "}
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
            <code className="hn-kbd">SHA256SUMS</code>. <Link to="/privacy">Privacy &amp; trust</Link> lists everything it does on your computer. If you'd rather
            not inject anything, take Vigil Mod.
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
            Vigil Inject: download the new version and run it. On Windows it offers to replace the installed one; if your launcher starts Vigil on Linux or
            macOS, run the new one once with <code className="hn-kbd">--install</code>. Vigil Mod: replace the file in your mods folder. Then restart the game if
            it was running.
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
              Then delete the program and <Link to="#folder">Vigil's folder</Link>, on macOS also <code className="hn-kbd">~/Library/Vigil</code>.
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
              On Windows, an installed Vigil waits beside the clock. If its icon isn't there, start Vigil from the Start menu. A game that it already tried is only tried
              again when you open its window.
            </li>
            <li>
              On Linux and macOS, start it in a terminal to see what it says. Lunar Client lets Vigil in only through its launcher:{" "}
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
            1.21.11 and later, all of them.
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

/** A link to one question opens it, also when the question is on this page already. */
function useLinkedQuestion() {
  const { hash, key } = useLocation();
  useEffect(() => {
    const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView();
  }, [hash, key]);
}

export function Help() {
  usePageTitle(PAGES["/help"].title);
  useLinkedQuestion();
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
