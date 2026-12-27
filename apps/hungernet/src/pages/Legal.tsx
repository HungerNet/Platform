import { PageHeader, usePageTitle } from "@hungernet/ui";
import { settingsUrl } from "@hungernet/api-client";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PAGES } from "../sitePages";

/*
 * The privacy policy and terms for every HungerNet site. Each site's footer links here; there is
 * deliberately one copy, so the sites can never disagree. Keep the text true to what the code
 * does: when cookies, third parties or stored data change, update this page and the date.
 */

// When either changes significantly, update its date here and its version in
// backend/app/core/legal.py: signed-in people are then asked again (see LegalBanner).
const TERMS_EFFECTIVE = "December 20, 2026";
const PRIVACY_EFFECTIVE = "December 27, 2026";
const CONTACT = "support@hungernet.dev";

const SITES = [
  ["hungernet.dev", "projects, profiles and teams"],
  ["account.hungernet.dev", "sign-in and account settings"],
  ["admin.hungernet.dev", "moderation, for HungerNet staff"],
  ["status.hungernet.dev", "whether everything is working"],
  ["hungersmp.com", "the Hunger SMP Minecraft server"],
  ["optifineforfabric.com", "OptiFine for Fabric"],
  ["vigilclient.com", "Vigil"],
  ["ifamished.com", "iFamished"],
] as const;

const COOKIES = [
  ["hungernet_session", "Keeps you signed in on hungernet.dev and its subdomains.", "Until you sign out, or up to 90 days"],
  [
    "hungernet_refresh_<site>",
    "Keeps you signed in on a site outside hungernet.dev, such as hungersmp.com.",
    "Until you sign out, or up to 90 days",
  ],
  ["hungernet_csrf, hungernet_csrf_<site>", "Proves that a change to your account came from our own pages.", "Up to 90 days"],
  ["hungernet_csrf_oauth", "Links a sign-in with Google, GitHub, Discord or Microsoft to the browser that started it.", "10 minutes"],
  ["hn_theme", "Remembers whether you chose light or dark mode.", "1 year"],
] as const;

function Mail() {
  return <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;
}

function LegalPage({
  path,
  title,
  description,
  effective,
  children,
}: {
  path: "/privacy" | "/terms";
  title: string;
  description: string;
  effective: string;
  children: ReactNode;
}) {
  usePageTitle(PAGES[path].title);
  return (
    <div className="hn-container hub-page">
      <PageHeader title={title} description={description} />
      <article className="hn-prose hub-legal">
        <p className="hn-muted">Effective {effective}</p>
        {children}
      </article>
    </div>
  );
}

export function PrivacyPolicy() {
  return (
    <LegalPage
      path="/privacy"
      title="Privacy policy"
      description={PAGES["/privacy"].description}
      effective={PRIVACY_EFFECTIVE}
    >
      <h2 id="summary">The short version</h2>
      <ul>
        <li>
          You can read every HungerNet site without an account. We only collect personal information when you sign up, or when you play on
          the Hunger SMP Minecraft server.
        </li>
        <li>We have no analytics, advertising or tracking cookies, and we don't sell or share your information for advertising.</li>
        <li>Our cookies keep you signed in, protect your account and remember your light or dark mode choice. That's all they do.</li>
        <li>
          You can download a copy of your data or delete your account yourself at any time.
        </li>
      </ul>

      <h2 id="who">Who we are</h2>
      <p>
        HungerNet runs these sites, which share one account system. This policy covers all of them and the API behind them at
        api.hungernet.dev:
      </p>
      <ul>
        {SITES.map(([site, what]) => (
          <li key={site}>
            <strong>{site}</strong>: {what}
          </li>
        ))}
      </ul>
      <p>
        We don't have a Data Protection Officer. For anything about your privacy, email <Mail />.
      </p>
      <p>
        This policy covers our websites. The Vigil app has no accounts and sends nothing to HungerNet; its own{" "}
        <a href="https://vigilclient.com/privacy">privacy page</a> explains what it does on your computer. The Hunger SMP Minecraft server
        has its own rules, but this policy does cover the <a href="#minecraft">statistics it shows on our sites</a>.
      </p>

      <h2 id="collect">What we collect</h2>
      <h3>When you create an account</h3>
      <ul>
        <li>Your username and display name.</li>
        <li>Your email address, if you sign up with one or the sign-in service you use shares it.</li>
        <li>Your password, stored only as a one-way hash that we can't turn back into the password.</li>
        <li>If you turn on two-factor sign-in, the secret your authenticator app uses.</li>
        <li>
          If you add a passkey, its public key, the name you give it, and when you added and last used it. Your fingerprint, face or PIN
          never leaves your device.
        </li>
        <li>Which version of the terms of service you accepted and when, and which version of this policy you've been shown.</li>
        <li>
          If you sign in with Google, GitHub, Discord or Microsoft, the ID that service gives your account, the email address and the
          profile picture it shares with us.
        </li>
      </ul>
      <h3>What you add</h3>
      <p>
        Your profile picture, background, bio, About text, links, colours and custom status. Also the projects, teams, gallery images,
        releases, stars, follows, watched projects and reports you create. Most of this is meant to be public: see{" "}
        <a href="#public">what other people can see</a>.
      </p>
      <h3>While you use the sites</h3>
      <ul>
        <li>
          <strong>Sign-in sessions:</strong> when each session started, when it was last used, when it expires, and your browser's
          user-agent string, which names your browser and operating system. You can see and end them in{" "}
          <a href={settingsUrl("sessions")}>your sessions</a>.
        </li>
        <li>
          <strong>Online status:</strong> while you have hungernet.dev, Account or Admin open and are signed in, your browser tells us
          every minute that you're active. We use that to show you as online and to record when you were last active. Hunger SMP,
          OptiFine for Fabric, Vigil and iFamished never report this.
        </li>
        <li>
          <strong>Activity log:</strong> we record important actions, such as changes to accounts, projects, roles and ownership, and
          what moderators do, along with who did them and when.
        </li>
        <li>
          <strong>IP address:</strong> to stop people from flooding the sign-in and other forms, we count requests from each IP
          address over a 60-second window. That count is temporary, and we don't store IP addresses with your account. Our own server
          logs record which page was requested, the result and how long it took, but not your IP address.
        </li>
        <li>
          <strong>Emails we send you:</strong> the address, the subject, when it was sent and whether it arrived. We erase what the
          message said once it has been sent.
        </li>
        <li>
          <strong>Error reports:</strong> when a page or our server hits an unexpected problem, we record what went wrong, which page it
          happened on, and the kind of browser and operating system. Reports aren't linked to your account, and we remove email
          addresses, IP addresses and sign-in tokens from them.
        </li>
        <li>
          <strong>Notifications:</strong> what the bell on hungernet.dev told you, such as a new release of a project you watch, and
          whether you've seen it; and what you chose to be told about.
        </li>
        <li>
          <strong>HungerAPI:</strong> if you ask for a token, what you asked for and why, our answer, which tokens you have, and how many
          requests each made and when it was last used. We never store a token's secret. Once a request is answered or a token ends, we delete its record after a year.
        </li>
      </ul>
      <h3 id="minecraft">When you play on Hunger SMP</h3>
      <p>
        The server sends us your Minecraft name and ID, when you first and last played, your current experience level, and the totals the game itself keeps, such as time
        played, deaths, kills, distance travelled, blocks mined and villager trades. This happens whether or not you have a HungerNet account. It never
        sends chat, your position or your IP address.
      </p>
      <p>
        We also keep what you added each day, for the weekly and monthly leaderboards, for about 13 months, when you reached a
        milestone such as 100 hours played, and which weeks and months you won.
      </p>
      <p>
        hungersmp.com shows these on its leaderboards and on a page for each player, and the server announces milestones in the game. To take yours down, type <code>/link hide</code> on
        the server, or switch off public statistics under <a href={settingsUrl("minecraft")}>Minecraft</a> in Account settings. We then
        erase them, and take in no new ones until you show them again.
      </p>
      <p>
        If you type <code>/link</code> and finish on our site, we record which HungerNet account the player belongs to. You choose
        whether your profile and the player page point at each other, and you can undo the link at any time.
      </p>
      <p>
        Through <a href="https://hungersmp.com/api">HungerAPI</a>, other people's programs can read from the server who is online and what
        happens in the game, such as joins and deaths. They need a token from us, which we can take back. hungersmp.com/api also
        shows anyone who is online. If you hid your statistics, programs don&apos;t get your name in either, only how many are online. It
        can still be in what other people write in chat, and in the server&apos;s console, for the few programs that we let read those.
      </p>
      <p>
        If you've also connected Discord, our Discord bot gets your Discord ID and gives you a role for linked players in the Hunger SMP
        Discord, where other members can see it. Undoing the link, or disconnecting Discord, takes the role away.
      </p>
      <p>We don't collect payment details, precise location, government ID numbers or any other sensitive personal information.</p>

      <h2 id="use">How we use it</h2>
      <ul>
        <li>To create your account, sign you in and keep you signed in across our sites.</li>
        <li>To show your profile, projects and teams the way you set them up.</li>
        <li>To show Hunger SMP's players, leaderboards and player count.</li>
        <li>
          To keep accounts safe: two-factor sign-in, the identity checks before sensitive changes, limits on repeated requests, and the
          activity log.
        </li>
        <li>To review reports and enforce the <Link to="/terms">terms</Link>.</li>
        <li>
          To email you about your account: confirming your address, resetting your password, codes, security notices, decisions
          about your projects and, as you choose in your account's notification settings, new sign-ins, new releases of projects you watch
          and other activity. We don't send marketing.
        </li>
        <li>To find and fix problems with the sites.</li>
        <li>To answer you when you contact us.</li>
      </ul>
      <p>
        If you're in the European Economic Area or the UK, we rely on two legal bases:
      </p>
      <ul>
        <li>
          <strong>Providing the service you asked for:</strong> your account, profile and content.
        </li>
        <li>
          <strong>Our legitimate interest in keeping the sites secure and free of abuse:</strong> rate limits, the activity log,
          security emails, error reports, backups and moderation.
        </li>
        <li>
          <strong>Our legitimate interest in running a community server:</strong> Hunger SMP's leaderboards and player pages, which you can
          leave at any time.
        </li>
      </ul>

      <h2 id="public">What other people can see</h2>
      <p>
        Your profile is public unless you make it private. Public profiles show your username, display name, profile picture,
        background, bio, About text, links, badges and the projects you publish.
      </p>
      <p>
        Your online status, custom status, teams and starred projects are also public, but you can hide each of them in{" "}
        <a href={settingsUrl("profile")}>your profile settings</a>. You can also appear offline for a while.
      </p>
      <p>
        Hunger SMP players and their statistics are public unless <a href="#minecraft">hidden</a>. We ask search engines not to list the
        player pages. A linked player shows your profile, and your profile shows the player, unless you turn that off.
      </p>
      <p>Your email address, sessions and sign-in details are never shown to other users.</p>
      <p>HungerNet administrators can see account details, sessions and the activity log so they can moderate and help with problems.</p>

      <h2 id="cookies">Cookies and browser storage</h2>
      <p>
        We use only the cookies below. They're needed to sign you in and keep your account safe, or they remember a choice you made, so
        there's nothing to opt into and no cookie banner.
      </p>
      <dl className="hub-legal-cookies">
        {COOKIES.map(([name, what, how]) => (
          <div key={name}>
            <dt>
              <code>{name}</code>
            </dt>
            <dd>{what}</dd>
            <dd className="hn-muted">Kept: {how.charAt(0).toLowerCase() + how.slice(1)}</dd>
          </div>
        ))}
      </dl>
      <p>
        Some pages also keep small things in your browser's storage. hungernet.dev stores the hidden profile checklist, and on localhost
        it stores the theme choice instead of using a cookie. Pages also cache data like download lists for the current tab. None of this
        is sent to anyone.
      </p>

      <h2 id="others">Services we use</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts our websites and passes your requests to our API. Like any web host, it handles your IP
          address and browser details to deliver pages, and it keeps request logs for a limited time. It also delivers the emails we send
          you, so it handles your email address and the message, and may store our encrypted backups.
        </li>
        <li>
          <strong>Our server host</strong> runs the API and stores the database and uploaded images, on servers in the United States.
        </li>
        <li>
          <strong>Google, GitHub, Discord and Microsoft</strong> handle sign-in, but only if you choose to sign in with one of them. They
          tell us the details listed above. If your profile picture comes from one of them, your browser loads it from that service.
        </li>
        <li>
          <strong>Public APIs your browser calls directly.</strong> No HungerNet account data is sent to any of them, but like any website
          they see your IP address and browser details:
          <ul>
            <li>
              Hunger SMP asks mcsrvstat.us whether the server is online. Our server status checker asks it too, and passes on the address
              you enter.
            </li>
            <li>Pages that show a Minecraft player load their skin from Mojang (textures.minecraft.net).</li>
            <li>OptiFine for Fabric, iFamished and project pages ask Modrinth for download information.</li>
            <li>Vigil and project pages ask GitHub for releases.</li>
          </ul>
        </li>
        <li>
          <strong>Mojang</strong> tells our server which skin a Hunger SMP player wears. We send it the player's Minecraft ID, nothing else.
        </li>
        <li>
          <strong>Other sites:</strong> links to Discord, Modrinth, GitHub, SparkedHost and other sites lead to services with their own
          privacy policies. Our SparkedHost link is an affiliate link, so SparkedHost knows you came from us.
        </li>
      </ul>
      <p>We don't sell your personal information, and we don't share it for advertising.</p>
      <p>We'll share it only if the law requires us to, or if we need to protect people or the sites from harm.</p>

      <h2 id="security">How we protect it</h2>
      <ul>
        <li>Every connection to our sites is encrypted with HTTPS.</li>
        <li>Passwords and sign-in tokens are stored only as hashes.</li>
        <li>Repeated wrong passwords or codes lock sign-in to that account for a while.</li>
        <li>Backups are encrypted.</li>
        <li>Sign-in cookies can't be read by scripts on the page.</li>
        <li>Sensitive changes ask you to confirm your identity again.</li>
        <li>Only HungerNet administrators can see account data, and what they change is recorded.</li>
      </ul>
      <p>
        No system is perfectly secure. If we learn of a breach that affects your information, we'll tell you as the law requires.
      </p>

      <h2 id="keep">How long we keep it</h2>
      <p>We keep your account information for as long as your account exists.</p>
      <p>
        You can delete your account at any time under <a href={`${settingsUrl("security")}#delete`}>Sign-in &amp; security</a> in
        Account settings. That deletes, straight away:
      </p>
      <ul>
        <li>your profile, uploaded profile images, sign-in sessions, passkeys and linked sign-in services;</li>
        <li>your follows, stars, watched projects, notifications, and team and project memberships;</li>
        <li>reports other people filed about your profile;</li>
        <li>
          the projects you own, with their images and releases, and any team that has no one else in it. Before deleting, you can
          offer a project to someone else, and a team with other members must be handed on first.
        </li>
      </ul>
      <p>
        Reports you filed and entries in the activity log stay, but are no longer linked to your account. The text of older entries
        may still mention your username. Your Minecraft player stays on Hunger SMP's leaderboards, no longer linked to you; hide it first if
        you don't want that. Moderators can also delete an account that breaks the <Link to="/terms">terms</Link>.
      </p>

      <p>Some things we keep for a set time:</p>
      <ul>
        <li>
          The record of emails we sent: 30 days. If an address turns out not to exist, we keep it on a list so we don't write to it again.
        </li>
        <li>Error reports: 90 days after the problem last happened.</li>
        <li>Notifications: 60 days after you've seen them, or 180 days if you haven't.</li>
        <li>Hunger SMP statistics: until you hide them. How many people were online, without names: about 13 months.</li>
        <li>
          Backups: about 30 days. They're encrypted and used only to recover from a failure, so a deleted account can stay in a backup
          until that backup is removed.
        </li>
      </ul>

      <h2 id="rights">Your choices and rights</h2>
      <p>
        You can change most of your information yourself in <a href={settingsUrl("profile")}>Account settings</a>: your profile, privacy
        switches, online status, optional emails, sessions and linked sign-in services. You can also{" "}
        <a href={`${settingsUrl("security")}#data`}>download a copy of your data</a> as a zip of JSON files and images, or{" "}
        <a href={`${settingsUrl("security")}#delete`}>delete your account</a> there.
      </p>
      <p>For anything else, email <Mail />. You can ask us to:</p>
      <ul>
        <li>tell you what personal information we hold about you, or send you a copy if you can't download it yourself;</li>
        <li>correct anything that's wrong;</li>
        <li>delete your account or particular information, if you can't do it yourself;</li>
        <li>stop or limit a particular use of your information, or object to it.</li>
      </ul>
      <p>
        We may need to confirm the request comes from you first, for example by asking you to write from the email address on your
        account or to sign in. We'll answer within one month, or within the time the law in your location sets, if that's shorter.
      </p>
      <p>We will never treat you differently for using these rights.</p>
      <p>
        If you're in the European Economic Area or the UK, you can also complain to your data protection authority.
      </p>
      <p>
        If you live in a US state with a privacy law, such as California, the rights above are yours under that law too. We don't sell
        or share personal information for advertising, and we don't use sensitive personal information.
      </p>
      <p>
        If we turn down a request, you can appeal within 60 days by emailing <Mail />. Include your original request, the date of our
        answer and why you think we got it wrong.
      </p>

      <h2 id="transfers">Where your information goes</h2>
      <p>
        Our database is in the United States, and Cloudflare delivers our sites from data centres around the world. If you live outside
        the United States, your information is transferred there. We protect it as this policy describes wherever it's processed.
      </p>

      <h2 id="children">Children</h2>
      <p>
        You must be 13 or older to create a HungerNet account, or older if the law where you live sets a higher age for using online
        services without a parent's permission. If we learn that an account belongs to someone younger than that, we'll delete it. If
        you're a parent and think this has happened, email <Mail />.
      </p>

      <h2 id="changes">Changes to this policy</h2>
      <p>
        When we change this policy, we'll update the date at the top. For significant changes, we'll also show a notice to everyone
        signed in to our sites, and keep showing it until you've seen it.
      </p>

      <h2 id="contact">Contact</h2>
      <p>
        Questions or requests about your privacy: <Mail />.
      </p>
    </LegalPage>
  );
}

export function TermsOfService() {
  return (
    <LegalPage
      path="/terms"
      title="Terms of service"
      description={PAGES["/terms"].description}
      effective={TERMS_EFFECTIVE}
    >
      <h2 id="agreement">Agreement</h2>
      <p>
        These terms cover every HungerNet site:
      </p>
      <ul>
        {SITES.map(([site]) => (
          <li key={site}>{site}</li>
        ))}
      </ul>
      <p>
        They also cover the HungerNet API. By using the sites or creating an account, you agree to these terms and to our{" "}
        <Link to="/privacy">privacy policy</Link>. If you don't agree, please don't use the sites.
      </p>
      <p>
        Playing on the Hunger SMP Minecraft server is also covered by the <a href="https://hungersmp.com/rules">server rules</a>.
      </p>

      <h2 id="accounts">Your account</h2>
      <ul>
        <li>
          You must be 13 or older to create an account, or older if the law where you live sets a higher age for using online
          services without a parent's permission.
        </li>
        <li>Keep your sign-in details to yourself; you're responsible for what happens on your account.</li>
        <li>Turn on two-factor sign-in if you can.</li>
        <li>Tell us right away at <Mail /> if you think someone else got in.</li>
        <li>Don't impersonate someone else or pick a username meant to mislead.</li>
        <li>Don't create accounts to get around a suspension.</li>
      </ul>
      <p>
        We may change or reclaim a username that breaks these terms, or one that misleads people about who's behind it.
      </p>

      <h2 id="content">What you publish</h2>
      <p>
        You keep ownership of what you post: your profile, projects, images, releases and anything else. You give HungerNet a worldwide,
        free licence to store, copy and display it, and to adapt it (for example, resizing images). We use that licence only to run the
        sites and show your content the way you set it up. It ends when you delete the content or your account, except for copies other
        people already made or that we must keep by law.
      </p>
      <p>
        Only publish things you have the right to share. Files and links you publish must match what you describe. You're responsible
        for your projects and for any licence you attach to them.
      </p>

      <h2 id="rules">Rules</h2>
      <p>Don't use the sites to:</p>
      <ul>
        <li>break the law or help anyone else break it;</li>
        <li>harass, threaten or dox people, or post hateful content;</li>
        <li>post sexual content involving minors, or sexual or graphic violent content anywhere;</li>
        <li>share malware, or software that hides what it does;</li>
        <li>infringe someone else's copyright, trademark or other rights;</li>
        <li>spam, scam or mislead people, including with fake projects, downloads or stats;</li>
        <li>
          attack, overload or probe the sites, get around rate limits or security checks, or reach accounts or data that aren't yours;
        </li>
        <li>scrape the sites in a way that strains them, or copy other people's profiles to republish them.</li>
      </ul>
      <p>
        Report anything that breaks these rules with the report button on the profile or project. To report a security problem, email{" "}
        <Mail />.
      </p>

      <h2 id="moderation">Moderation</h2>
      <p>
        HungerNet moderators review reports. If something breaks these terms, they may:
      </p>
      <ul>
        <li>hide or take down the content;</li>
        <li>remove someone's ability to publish;</li>
        <li>transfer ownership of a project;</li>
        <li>suspend or delete an account.</li>
      </ul>
      <p>
        When we take down a project, its owner sees the reason. If you think we got it wrong, email <Mail />.
      </p>
      <p>
        We try to be fair, but we don't promise to review every piece of content. Content on the sites comes from its authors, not from
        HungerNet.
      </p>

      <h2 id="software">Software and downloads</h2>
      <p>
        Some sites offer software, such as Vigil and OptiFine for Fabric. Each program's own licence decides how you can use, change and
        share it; where that licence differs from these terms, the licence wins.
      </p>
      <p>
        Mods and clients can get you banned from Minecraft servers, so check each server's rules before you play. Downloads linked from
        Modrinth, GitHub or other sites are governed by those sites' terms.
      </p>
      <p>
        HungerNet isn't affiliated with or endorsed by Mojang, Microsoft, Hypixel, Lunar Client or OptiFine. Minecraft is a trademark of
        Mojang.
      </p>

      <h2 id="ours">Our sites and names</h2>
      <p>
        The HungerNet name and logos, and the names and logos of our products, belong to HungerNet. Don't use them in a way that suggests
        we made or endorse something we didn't. Open-source code we publish is covered by its own licence.
      </p>

      <h2 id="ending">Closing your account</h2>
      <p>
        You can stop using the sites at any time, and delete your account yourself under{" "}
        <a href={`${settingsUrl("security")}#delete`}>Sign-in &amp; security</a> in Account settings. Projects you own are deleted with
        it, so offer any you want to keep to someone else first. The <Link to="/privacy#keep">privacy policy</Link> lists everything
        that's deleted.
      </p>
      <p>We may suspend or close an account that breaks these terms.</p>
      <p>
        We may change or stop any site or feature. If we shut down a site, we'll try to give notice first.
      </p>

      <h2 id="warranty">No warranty</h2>
      <p>
        The sites and our software are free and provided as they are, without promises that they'll be available, error-free or fit for
        a particular purpose, as far as the law allows. Back up anything you can't afford to lose.
      </p>

      <h2 id="liability">Limits on liability</h2>
      <p>
        As far as the law allows, HungerNet isn't liable for indirect or consequential losses, lost data or lost profits from using the
        sites or our software. HungerNet's total liability to you is limited to the amount you paid us in the last 12 months, which for
        free services is nothing.
      </p>
      <p>Nothing in these terms limits rights that the law in your location doesn't allow us to limit.</p>

      <h2 id="changes">Changes to these terms</h2>
      <p>
        When we change these terms, we'll update the date at the top. For significant changes, we'll also ask everyone signed in to
        our sites to read and accept the new terms. If you keep using the sites after a change takes effect, you accept the new terms.
      </p>

      <h2 id="contact">Contact</h2>
      <p>
        Questions about these terms: <Mail />.
      </p>
    </LegalPage>
  );
}
