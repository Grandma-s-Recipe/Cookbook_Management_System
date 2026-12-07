import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Help, privacy, and terms',
  description: 'How to use Forkful, answers to common questions, the privacy policy, and the terms of use.',
}

// SRS §2.7 (how-to guides and FAQ) and §6.4 (privacy policy and terms, linked from every page's
// footer as #privacy and #terms). The import's user agent links here, to #forkfulbot.
// Keep this page in step with the code: the numbers below (timeouts, limits, retention) come from
// src/lib/auth/session.ts, src/lib/accounts.ts, app.settings, and .github/workflows/backup.yml.

const UPDATED = '6 December 2026'
const REPO = 'https://github.com/Grandma-s-Recipe/Cookbook_Management_System'
const EMAIL = 'forkful.app@outlook.com' // also the sender of Forkful's emails (EMAIL_FROM)

export default function HelpPage() {
  return (
    <article className="help-page">
      <h1>Help</h1>
      <p className="lead">How to use Forkful, answers to common questions, and the rules we follow with your data.</p>

      <nav aria-labelledby="help-contents" className="help-contents">
        <h2 id="help-contents" className="visually-hidden">On this page</h2>
        <ul>
          <li><a href="#start">Getting started</a></li>
          <li><a href="#guides">How-to guides</a></li>
          <li><a href="#faq">Questions and answers</a></li>
          <li><a href="#privacy">Privacy policy</a></li>
          <li><a href="#terms">Terms of use</a></li>
          <li><a href="#forkfulbot">For website owners: ForkfulBot</a></li>
          <li><a href="#contact">Contact</a></li>
        </ul>
      </nav>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="start">
        <h2 id="start">Getting started</h2>
        <p>
          You can search the catalog and read every recipe without an account. To save recipes, add your own, and
          scan printed ones, <Link href="/signup">create a free account</Link>:
        </p>
        <ol>
          <li>Choose a username and password (at least 8 characters), enter your email, and confirm you’re 13 or older.</li>
          <li>Open the email we send and click <strong>Verify my email</strong>. The link works once, for 24 hours. If it doesn’t arrive, check your spam folder, or ask for a new one on the login page.</li>
          <li><Link href="/login">Log in</Link> with your username or email.</li>
        </ol>
        <p>For your safety, you’re logged out after 30 minutes without activity, and always within 12 hours.</p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="guides">
        <h2 id="guides">How-to guides</h2>

        <h3 id="find">Find a recipe</h3>
        <ol>
          <li>Open <Link href="/catalog">Search</Link>.</li>
          <li>Type words from the title, cuisine, or description. Small typos are fine (“chiken cury” finds Chicken Curry).</li>
          <li>Narrow the list with <strong>Cuisine</strong> and <strong>Tags</strong>, and change the order with <strong>Sort by</strong>: best match, newest, or title A–Z. Then press <strong>Search</strong> (or <strong>Apply tags</strong>) to update the results.</li>
          <li>Remove a filter with its <strong>Remove</strong> link, or start over with <strong>Remove all filters</strong>.</li>
        </ol>
        <p>Every catalog recipe shows where it came from. “Forkful Team” recipes were written by us; others link to the site they came from.</p>

        <h3 id="save-copy">Save a copy and make it yours</h3>
        <ol>
          <li>On a catalog recipe, click <strong>Save a Copy</strong>. The copy opens straight away and is in your <Link href="/library">Library</Link>.</li>
          <li>Click <strong>Edit recipe</strong> to change anything: amounts, steps, the photo, tags, and your own notes.</li>
        </ol>
        <p>
          The catalog recipe never changes. A copy you’ve edited shows <strong>Modified</strong>. If the original is
          later changed or removed, your copy stays as it is and says so.
        </p>

        <h3 id="new-recipe">Add your own recipe</h3>
        <ol>
          <li>In your Library, click <strong>New private recipe</strong>.</li>
          <li>Fill in a title, at least one ingredient, and at least one step (fields marked * are required). For each ingredient, enter the amount, choose a unit, and type the ingredient. Use <strong>To</strong> for ranges like 2–3 cups.</li>
          <li>Add ingredients and steps with the buttons under each list, and reorder them with <strong>Up</strong> and <strong>Down</strong>.</li>
          <li>Click <strong>Save recipe</strong>.</li>
        </ol>
        <p>
          While you type, a draft is kept in your browser. If the page closes by accident, open New private recipe
          again and choose <strong>Restore my changes</strong>. Private recipes are visible only to you.
        </p>

        <h3 id="scan">Scan a printed recipe</h3>
        <ol>
          <li>Click <strong>New private recipe</strong>, then <strong>Scan a printed recipe</strong>.</li>
          <li>Choose a photo or scan of the recipe: JPG, PNG, or a PDF of up to 5 pages, 10 MB at most. On a phone you can take the photo there and then.</li>
          <li>Wait while it reads the text. The first scan takes longer, because your browser downloads the reading tools.</li>
          <li>Check every field against your scan, which stays on screen next to the form, fix anything misread, and save.</li>
        </ol>
        <p>
          Reading happens entirely in your browser: the scan is never uploaded or kept. Clear, flat, well-lit printed
          text works best; handwriting and fractions like ¾ are often misread. If reading fails, you can try again or
          type the recipe in while looking at the scan.
        </p>

        <h3 id="photos">Add a photo of the dish</h3>
        <p>
          In the recipe form, under <strong>Dish photo</strong>, choose a JPG or PNG (up to 10 MB). It’s shrunk and
          saved with the recipe; lists show a small version. To change it, choose another; to take it off, use
          <strong> Remove the photo</strong>. A saved copy starts with the catalog recipe’s photo, and you can replace it.
        </p>

        <h3 id="scale">Change servings and units</h3>
        <p>
          On any recipe, use <strong>Servings</strong> to scale the amounts, and <strong>Units</strong> to show them in
          US measures, metric, or as written (<strong>As written</strong> shows the amounts as entered). This only changes what’s on screen. To keep a scaled version, use the
          button that appears below the controls: it saves a new copy of a catalog recipe, or updates your own recipe
          after asking. Set the units you usually want on your <Link href="/profile">Profile</Link>.
        </p>

        <h3 id="cooking">Cook with cooking mode</h3>
        <ol>
          <li>On a recipe, set the servings and units, then click <strong>Cooking Mode</strong>.</li>
          <li>One step shows at a time, in large text. Use <strong>Next</strong> and <strong>Previous</strong> (or the arrow keys), and open <strong>Ingredients</strong> whenever you need them.</li>
          <li>Your screen stays on while it’s open. If your browser can’t do that, it tells you.</li>
          <li>It closes at the last step, with <strong>Exit cooking mode</strong> or the Esc key, when you switch to another tab or app, or after 60 minutes. If it closed early, the recipe page offers to carry on from the same step.</li>
        </ol>

        <h3 id="print">Print a recipe</h3>
        <p>
          Click <strong>Print</strong> on a recipe (or use your browser’s print command). The printout has just the
          recipe, in black and white, with the servings and units you chose on screen.
        </p>

        <h3 id="library">Organize your Library</h3>
        <ul>
          <li>Search your Library by title, ingredient, or tag, and sort it by last changed, date added, or title; press <strong>Search</strong> after changing the tag or sort.</li>
          <li>Add tags when you edit a recipe, separated by commas (for example: dinner, quick, family). Then pick a tag in the <strong>Tag</strong> list to see only those recipes.</li>
          <li>Each Library holds up to 100 recipes. You’ll see a warning when it’s nearly full.</li>
        </ul>

        <h3 id="delete">Delete recipes</h3>
        <p>
          To delete one recipe, open it and click <strong>Delete</strong>. To delete several, tick them in your Library
          and click <strong>Delete selected…</strong>. You’ll always be asked to confirm. Deleting is permanent and
          removes the recipe’s photo too. Deleting a saved copy doesn’t affect the catalog recipe.
        </p>

        <h3 id="profile">Change your username, email, or password</h3>
        <p>
          On your <Link href="/profile">Profile</Link>, each change asks for your current password. A new email address
          gets a confirmation link that works for 24 hours; your old address stays until you click it, and gets a
          notice about the change. Changing your password logs you out everywhere else.
        </p>

        <h3 id="delete-account">Delete your account</h3>
        <p>
          On your Profile, choose <strong>Delete my account…</strong>, enter your password, tick the box, and click <strong>Delete my account</strong>. Your account,
          recipes, tags, and photos are deleted at once. See <a href="#retention">how long data is kept</a> for backups.
        </p>

        <h3 id="colors">Change the site’s colors</h3>
        <p>
          Use <strong>Colors</strong> at the bottom of any page to pick Autumn bouquet, Silverware, or Grandma’s
          kitchen. Each has a dark version that’s used when your device is set to dark mode. Your choice is saved in
          this browser only.
        </p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="faq">
        <h2 id="faq">Questions and answers</h2>

        <h3>I didn’t get the verification email.</h3>
        <p>
          Check your spam or junk folder first: our emails come from a free sending service and sometimes land there.
          Then use <strong>Send a new verification link</strong> on the <Link href="/login">login page</Link>. Accounts
          that are never verified are deleted after 7 days, so you can sign up again with the same email after that.
        </p>

        <h3>Why was I logged out?</h3>
        <p>After 30 minutes without activity, and always 12 hours after logging in. Anything you were typing in a recipe form is kept as a draft in your browser.</p>

        <h3>I forgot my password.</h3>
        <p>On the login page, choose <strong>Forgot your password?</strong> and enter your email. The reset link works once, for 1 hour.</p>

        <h3>My Library is full.</h3>
        <p>Each Library holds up to 100 recipes. Delete some you don’t need, then save again.</p>

        <h3>Can anyone else see my recipes?</h3>
        <p>
          No. Saved copies and private recipes are visible only to you, and they never appear in the catalog or in
          search. The only exception is photos: see <a href="#photos-privacy">photos</a> in the privacy policy.
        </p>

        <h3>My copy says “Original updated” or “Original no longer available”.</h3>
        <p>The catalog recipe you copied was changed or removed after you saved it. Your copy is safe and stays exactly as you saved it.</p>

        <h3>Are the ingredients and allergens checked?</h3>
        <p>No. Forkful doesn’t check ingredient or allergen information. Always check labels and recipes yourself if you or someone you cook for has an allergy.</p>

        <h3>The scan got some words or amounts wrong.</h3>
        <p>That’s normal for photos of paper. Fix them in the form before saving. Straight, flat, well-lit photos of printed (not handwritten) recipes read best.</p>

        <h3>My screen still turns off in cooking mode.</h3>
        <p>Some browsers, and older versions of Safari, can’t keep the screen on; cooking mode tells you when that happens. Battery-saver modes can also turn it off.</p>

        <h3>Does Forkful work on my phone?</h3>
        <p>Yes. Forkful works in current web browsers on phones and computers; there’s no app to install. We’ve tested it in Chrome and Firefox on Windows and Android.</p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="privacy">
        <h2 id="privacy">Privacy policy</h2>
        <p className="hint">Last updated {UPDATED}.</p>
        <p>
          Forkful is a free, non-commercial student project made by team Grandma’s Recipe for a university software
          engineering class (CS445). This policy explains what we store, why, who else handles it, and how to delete it.
          We don’t sell your data, show ads, or track you across other sites.
        </p>

        <h3>What we store</h3>
        <ul>
          <li><strong>Your account:</strong> username, email address, a scrambled form of your password (an Argon2id hash: we can’t read your password), the date you confirmed you’re 13 or older, your unit preference, your role (user or admin), and whether your account is verified or disabled.</li>
          <li><strong>Your recipes:</strong> saved copies and private recipes, with their ingredients, steps, notes, tags, and photos.</li>
          <li><strong>Logins:</strong> for each time you’re logged in, a scrambled form of the login token in your cookie, and when it was last used.</li>
          <li><strong>Email links:</strong> a scrambled form of each verification, password-reset, or email-change link, and when it expires. A pending email change also stores the new address.</li>
        </ul>
        <p>We use this only to run Forkful: to log you in, keep your recipes, and send the emails you ask for.</p>

        <h3>What stays on your device</h3>
        <ul>
          <li><strong>Scans</strong> of printed recipes are read in your browser and never uploaded or kept. When you scan, your browser downloads the free reading tools (Tesseract.js and PDF.js) from jsDelivr, a public file service; your scan is not sent to it.</li>
          <li><strong>Drafts</strong> of recipes you’re typing are kept in your browser until you save or discard them. On a shared computer, save or discard your draft before you leave.</li>
          <li><strong>Your color choice</strong> is kept in your browser.</li>
        </ul>

        <h3 id="photos-privacy">Photos</h3>
        <p>
          Dish photos are shrunk, converted to WebP, and stripped of location and camera details before they’re
          stored. They’re kept in Vercel Blob storage at a web address made of long random characters. That address
          can’t be guessed, but anyone who has it can open the photo, so don’t add photos you need to keep secret.
        </p>

        <h3>Cookies</h3>
        <p>
          Forkful sets one cookie, <code>forkful_session</code>, only when you log in. It keeps you logged in and can’t
          be read by scripts on the page. We use no advertising, analytics, or tracking cookies.
        </p>

        <h3>Who else handles your data</h3>
        <p>We use these services, all on their free plans, to run Forkful:</p>
        <ul>
          <li><strong>Vercel</strong> hosts the website and stores photos, and keeps short-lived technical logs of requests.</li>
          <li><strong>Neon</strong> hosts the database, in the United States. Data is encrypted while stored and on its way between services.</li>
          <li><strong>Brevo</strong> sends our emails, so it receives your email address and the email’s contents.</li>
          <li><strong>GitHub</strong> holds our nightly database backups, encrypted with a password only our team has.</li>
          <li><strong>jsDelivr</strong> serves the scan-reading tools to your browser (it sees your browser’s request, not your scan).</li>
        </ul>
        <p>
          Our team can technically see stored data, and looks at it only to fix problems. Forkful’s admin pages show
          usernames, emails, account status, and how many recipes each account has, but not the recipes themselves.
        </p>

        <h3 id="retention">How long we keep it</h3>
        <ul>
          <li><strong>Deleted accounts and recipes</strong> leave the live database at once. We keep the last 7 nightly backups, so all copies are gone within 7 days.</li>
          <li><strong>Deleted or replaced photos</strong> are removed from storage at once.</li>
          <li><strong>Accounts never verified</strong> are deleted after 7 days.</li>
          <li><strong>Email links</strong> expire after 24 hours (verification and email change) or 1 hour (password reset); used and expired ones are deleted a day or two later.</li>
          <li><strong>Logins</strong> end after 30 minutes without activity, or 12 hours at most, and are then deleted.</li>
        </ul>

        <h3>Your choices</h3>
        <p>
          You can see and change your account details on your <Link href="/profile">Profile</Link>, edit or delete any
          of your recipes, and <Link href="/profile/delete">delete your account</Link> and everything in it at any time.
          For anything else about your data, <a href="#contact">contact us</a>.
        </p>

        <h3>Children</h3>
        <p>Forkful is for people aged 13 and over, and everyone confirms this when signing up. If you believe a child under 13 has an account, <a href="#contact">tell us</a> and we’ll delete it.</p>

        <h3>Security</h3>
        <p>
          The site only works over HTTPS. Passwords, login tokens, and email links are stored only in scrambled form.
          Each person can reach only their own recipes, which the database itself enforces. Backups are encrypted
          before they’re stored.
        </p>

        <h3>Changes</h3>
        <p>If this policy changes, we’ll update it here and change the date at the top.</p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="terms">
        <h2 id="terms">Terms of use</h2>
        <p className="hint">Last updated {UPDATED}.</p>
        <p>By using Forkful, you agree to these terms.</p>

        <h3>A free, non-commercial project</h3>
        <p>
          Forkful is a student project. It’s free, has no ads or payments, and is provided as it is, without any
          guarantee that it will always be available, error-free, or kept running. We may change or end it, and we
          aim to give notice on this page first.
        </p>

        <h3>Your account</h3>
        <ul>
          <li>You must be 13 or older. Each email address can have only one account.</li>
          <li>Keep your password to yourself. You’re responsible for what’s done with your account.</li>
          <li>Each account can hold up to 100 recipes.</li>
          <li>We may disable or delete accounts that break these terms, misuse the site, or try to reach other people’s data.</li>
        </ul>

        <h3>Your recipes and photos</h3>
        <p>
          Recipes and photos you add stay yours. You give us permission only to store and show them to you so the site
          works. Add only photos you took or have the right to use, and nothing illegal or harmful.
        </p>

        <h3>The catalog and its sources</h3>
        <ul>
          <li>Catalog recipes marked “Forkful Team” were written by our team.</li>
          <li>Other catalog recipes come from public recipe pages. Each one names the site it came from and links to it. We take only the recipe data the page publishes for search engines (title, short description, ingredients, steps, times), never its photos or articles.</li>
          <li>Saving a copy is for your own personal use. Please visit and support the original sites.</li>
          <li>Site owners can ask us to remove a recipe that came from their site; see <a href="#forkfulbot">ForkfulBot</a>. We handle requests within 5 business days.</li>
        </ul>

        <h3>Food safety</h3>
        <p>
          Recipes are for general information. Forkful doesn’t check ingredients, allergens, amounts, cooking times, or
          converted units. Use your own judgment, check allergens yourself, and cook food safely.
        </p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="forkfulbot">
        <h2 id="forkfulbot">For website owners: ForkfulBot</h2>
        <p>
          ForkfulBot is how Forkful’s admin adds a recipe page to the catalog. It isn’t a crawler: it visits only the
          single page an admin asks for, once, and never follows links. Its user agent includes
          {' '}<code>ForkfulBot/1.0</code> and a link to this section.
        </p>
        <ul>
          <li>It reads only the page’s schema.org Recipe data (the same data search engines use), and never copies photos.</li>
          <li>It follows <code>robots.txt</code>. To keep it away from your site, add:<br /><code>User-agent: ForkfulBot</code><br /><code>Disallow: /</code></li>
          <li>It also stops at pages marked <code>noai</code>.</li>
          <li>Every imported recipe names your site and links to the page it came from.</li>
        </ul>
        <p>To have a recipe from your site removed, <a href="#contact">contact us</a> with its address. We remove it within 5 business days.</p>
      </section>

      {/* ------------------------------------------------------------------ */}
      <section aria-labelledby="contact">
        <h2 id="contact">Contact</h2>
        <p>
          Email us at <a href={`mailto:${EMAIL}`}>{EMAIL}</a> for questions, problems with your account, requests
          about your data, and requests to remove a recipe from the catalog. It’s the same address our emails come
          from. Include your username if it’s about your account, but never your password: we’ll never ask for it.
        </p>
        <p>
          You can also report bugs on our project’s page on GitHub: <a href={`${REPO}/issues`}>open an issue</a>.
          Issues there are public, so keep private details out of them.
        </p>
      </section>
    </article>
  )
}
