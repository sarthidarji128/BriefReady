// Rule-based extraction. Every item produced here carries evidence that is a
// literal slice of the request, so it passes the grounding verifier by
// construction. The rule layer is deliberately conservative: when in doubt it
// marks a point Unclear rather than Confirmed.

import type { LexiconHit } from "./lexicon";
import { capitalise, clauses, overlaps, segmentAt, sentences, truncate, type Segment } from "./text";
import type { Category, Evidence, Item, Priority, ProjectType } from "./types";

export interface ExtractContext {
  text: string;
  type: ProjectType;
  vague: LexiconHit[];
  sentences: Segment[];
  nextId: () => string;
}

export function makeContext(text: string, type: ProjectType, vague: LexiconHit[]): ExtractContext {
  let n = 0;
  return { text, type, vague, sentences: sentences(text), nextId: () => `r${++n}` };
}

function ev(ctx: ExtractContext, start: number, end: number): Evidence {
  return { quote: ctx.text.slice(start, end), start, end };
}

function clauseAt(ctx: ExtractContext, index: number): Segment | undefined {
  const sentence = segmentAt(ctx.sentences, index);
  if (!sentence) return undefined;
  return segmentAt(clauses(ctx.text, sentence), index) ?? sentence;
}

function hedgeNear(ctx: ExtractContext, start: number, end: number): LexiconHit | undefined {
  const sentence = segmentAt(ctx.sentences, start);
  const clause = clauseAt(ctx, start);
  return ctx.vague.find((h) => {
    if (h.group !== "hedge") return false;
    if (clause && h.start >= clause.start && h.end <= clause.end) return true;
    // "online orders too if possible": hedge shortly after the keyword in the same sentence.
    return (
      !!sentence &&
      h.start >= end &&
      h.start - end <= 30 &&
      h.end <= sentence.end &&
      !/[,;]/.test(ctx.text.slice(end, h.start))
    );
  });
}

function negated(ctx: ExtractContext, start: number): boolean {
  const before = ctx.text.slice(Math.max(0, start - 28), start).toLowerCase();
  return /\b(no|not|without|don'?t|do not|doesn'?t|does not|never|skip|exclude)\b[^.,;]*$/.test(before);
}

function item(
  ctx: ExtractContext,
  fields: Omit<Item, "id" | "source"> & { source?: Item["source"] }
): Item {
  return { id: ctx.nextId(), source: "rule", ...fields };
}

// ---------------------------------------------------------------- deliverable

export function extractDeliverable(
  ctx: ExtractContext,
  matched: { text: string; start: number; end: number } | undefined,
  label: string
): Item[] {
  if (!matched) return [];
  // "logo" or "blog posts" reads better than the generic type label.
  const named = /^(branding|content)/i.test(label) || /^(web ?site|landing page|online (store|shop)|e-?commerce|web ?app)/i.test(matched.text);
  const what = named ? matched.text.toLowerCase() : label.toLowerCase();
  return [
    item(ctx, {
      category: "deliverable",
      status: "confirmed",
      statement: `Deliverable: ${what}`,
      evidence: [ev(ctx, matched.start, matched.end)],
    }),
  ];
}

// ---------------------------------------------------------------------- pages

const PAGE_NAMES: [RegExp, string][] = [
  [/\bhome ?(?:page)?\b|\blanding\b/i, "Home"],
  [/\babout(?: us)?\b/i, "About"],
  [/\bservices?\b/i, "Services"],
  [/\bmenu\b/i, "Menu"],
  [/\bcontact(?: us)?\b/i, "Contact"],
  [/\bgallery\b/i, "Gallery"],
  [/\bportfolio\b/i, "Portfolio"],
  [/\bblog\b/i, "Blog"],
  [/\b(?:shop|store)\b/i, "Shop"],
  [/\bproducts?\b/i, "Products"],
  [/\bpricing\b/i, "Pricing"],
  [/\bfaqs?\b/i, "FAQ"],
  [/\bteam\b/i, "Team"],
  [/\bcareers?\b/i, "Careers"],
  [/\btestimonials?\b/i, "Testimonials"],
  [/\bevents?\b/i, "Events"],
  [/\bnews\b/i, "News"],
  [/\bbooking\b/i, "Booking"],
  [/\bcheckout\b/i, "Checkout"],
  [/\bcart\b/i, "Cart"],
  [/\blog ?in\b/i, "Login"],
  [/\bsign ?up\b/i, "Sign-up"],
  [/\bdashboard\b/i, "Dashboard"],
  [/\bprofile\b/i, "Profile"],
  [/\bsettings\b/i, "Settings"],
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
};

export function extractPages(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  const unit = ctx.type === "mobile_app" || ctx.type === "web_app" ? "screens" : "pages";
  const pageWord = /\b(pages?|sections?|screens?|tabs?)\b/i;

  // Explicit counts: "5 pages", "a one-page site", "single page".
  const countRe = /\b(\d{1,3}|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)[- ](pages?|screens?|sections?|pager)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = countRe.exec(ctx.text))) {
    const word = m[1].toLowerCase();
    const n = /^\d+$/.test(word) ? parseInt(word, 10) : NUMBER_WORDS[word];
    const hedge = hedgeNear(ctx, m.index, m.index + m[0].length);
    const approx = ctx.vague.find((h) => h.group === "quantity" && h.end <= m!.index && m!.index - h.end <= 3);
    items.push(
      item(ctx, {
        category: "page",
        status: hedge || approx ? "unclear" : "confirmed",
        statement: n === 1 ? "Single-page layout" : `${n} ${unit}`,
        evidence: [ev(ctx, approx ? approx.start : m.index, m.index + m[0].length)],
        decisionId: unit === "pages" ? "pages" : "screens",
        note: hedge || approx ? "The number is approximate or hedged." : undefined,
      })
    );
  }

  // Named pages, only in sentences that talk about pages or sections.
  for (const sentence of ctx.sentences) {
    const listCue = ctx.type === "website" && /\b(have|include|including|with|needs?|want)\b/i.test(sentence.text);
    if (!pageWord.test(sentence.text) && !listCue) continue;
    const found: { name: string; start: number; end: number }[] = [];
    for (const [re, name] of PAGE_NAMES) {
      const g = new RegExp(re.source, "gi");
      let pm: RegExpExecArray | null;
      while ((pm = g.exec(sentence.text))) {
        const start = sentence.start + pm.index;
        if (negated(ctx, start)) continue;
        if (!found.some((f) => f.name === name)) found.push({ name, start, end: start + pm[0].length });
      }
    }
    if (found.length === 0) continue;
    // Without the word "page", require a list of at least two page names.
    if (!pageWord.test(sentence.text) && found.length < 2) continue;
    found.sort((a, b) => a.start - b.start);
    let end = found[found.length - 1].end;
    const tail = ctx.text.slice(end).match(/^\s*(pages?|sections?|screens?)\b/i);
    if (tail) end += tail[0].length;
    const hedge = hedgeNear(ctx, found[0].start, end);
    items.push(
      item(ctx, {
        category: "page",
        status: hedge ? "unclear" : "confirmed",
        statement: `${capitalise(unit)}: ${found.map((f) => f.name).join(", ")}`,
        evidence: [ev(ctx, found[0].start, end)],
        decisionId: unit === "pages" ? "pages" : "screens",
        parts: found.map((f) => `${f.name} ${unit === "pages" ? "page" : "screen"}`),
        note: hedge ? "The page list is hedged; confirm which pages are required." : undefined,
      })
    );
  }
  return items;
}

// ------------------------------------------------------------------- features

interface FeatureRule {
  re: RegExp;
  label: string;
  /** Page names that make this feature redundant when already listed as pages. */
  page?: string;
}

const FEATURES: FeatureRule[] = [
  { re: /\bonline (?:orders?|ordering)\b|\border(?:ing)? online\b|\btake orders\b|\bplace orders\b/i, label: "Online ordering" },
  { re: /\b(?:online )?payments?\b|\bpay online\b|\bcheckout\b|\bpayment gateway\b|\b(?:razorpay|stripe|paypal|upi)\b/i, label: "Online payments", page: "Checkout" },
  { re: /\bshopping cart\b|\bonline (?:store|shop)\b|\be-?commerce\b|\bsell (?:products|online|our)\b/i, label: "Online store" },
  { re: /\bbookings?\b|\bappointments?\b|\breservations?\b|\bbook (?:a|an|appointments?|tables?|slots?|sessions?|classes)\b/i, label: "Bookings / appointments", page: "Booking" },
  { re: /\blog ?in\b|\bsign ?in\b|\bsign ?up\b|\buser accounts?\b|\bregistration\b|\bregister\b/i, label: "User accounts and login", page: "Login" },
  { re: /\b(?:contact|enquiry|inquiry|feedback|registration|lead) forms?\b|\bforms?\b/i, label: "Form (contact / enquiry)" },
  { re: /\b(?:google )?maps?\b|\bdirections\b/i, label: "Map / location" },
  { re: /\bblog\b/i, label: "Blog", page: "Blog" },
  { re: /\bgallery\b/i, label: "Photo gallery", page: "Gallery" },
  { re: /\bsearch(?: bar| function(?:ality)?)?\b(?! engine)/i, label: "Search" },
  { re: /\bnewsletter\b|\bmailing list\b|\bemail sign ?ups?\b/i, label: "Newsletter sign-up" },
  { re: /\blive chat\b|\bchat ?bot\b|\bwhatsapp (?:button|chat|integration|link)\b|\bchat\b/i, label: "Chat / messaging" },
  { re: /\b(?:push )?notifications?\b|\breminders?\b|\balerts?\b/i, label: "Notifications" },
  { re: /\badmin (?:panel|dashboard|area)\b|\bcms\b|\bcontent management\b/i, label: "Admin panel / content management" },
  { re: /\bdashboard\b/i, label: "Dashboard", page: "Dashboard" },
  { re: /\bmulti-?lingual\b|\bmultiple languages\b|\btranslations?\b|\bin (?:hindi|gujarati|marathi|tamil|telugu|bengali|spanish|french|arabic|german)\b/i, label: "Multiple languages" },
  { re: /\bseo\b|\bsearch engine\b|\brank on google\b/i, label: "Search engine optimisation (SEO)" },
  { re: /\banalytics\b|\bgoogle analytics\b/i, label: "Analytics" },
  { re: /\breviews?\b|\btestimonials?\b|\bratings?\b/i, label: "Reviews / testimonials", page: "Testimonials" },
  { re: /\binstagram feed\b|\bsocial (?:media )?(?:links|icons|integration|feed)\b/i, label: "Social media links" },
  { re: /\breports?\b|\bexport to (?:excel|pdf|csv)\b|\binvoic(?:es|ing)\b/i, label: "Reports / invoices" },
  { re: /\binventory\b|\bstock (?:management|tracking)\b|\battendance\b|\b(?:order|delivery) tracking\b/i, label: "Tracking (inventory / attendance / orders)" },
  { re: /\buploads?\b|\bupload (?:files|photos|documents)\b/i, label: "File uploads" },
  { re: /\bdark mode\b/i, label: "Dark mode" },
  { re: /\bvideo (?:call|calls|calling|chat)\b/i, label: "Video calling" },
  { re: /\bsubscriptions?\b|\bmembership\b/i, label: "Subscriptions / membership" },
];

export function extractFeatures(ctx: ExtractContext, pages: Item[]): Item[] {
  const items: Item[] = [];
  const listedPages = new Set(pages.flatMap((p) => (p.parts ?? []).map((x) => x.split(" ")[0])));
  for (const rule of FEATURES) {
    const m = rule.re.exec(ctx.text);
    if (!m) continue;
    if (rule.page && listedPages.has(rule.page)) continue;
    const start = m.index;
    const end = start + m[0].length;
    // Skip page-name hits already covered by a page item ("contact page" is not a form).
    const clause = clauseAt(ctx, start) ?? { text: m[0], start, end };
    if (negated(ctx, start)) {
      items.push(
        item(ctx, {
          category: "constraint",
          status: "confirmed",
          statement: `Out of scope: ${rule.label.toLowerCase()}`,
          evidence: [ev(ctx, clause.start, clause.end)],
        })
      );
      continue;
    }
    const hedge = hedgeNear(ctx, start, end);
    let evEnd = clause.end;
    if (hedge && hedge.end > evEnd) evEnd = hedge.end;
    items.push(
      item(ctx, {
        category: "feature",
        status: hedge ? "unclear" : "confirmed",
        statement: rule.label,
        evidence: [ev(ctx, clause.start, evEnd)],
        note: hedge
          ? `Hedged with “${hedge.term}”: it is not clear whether this is part of the project.`
          : undefined,
        question: hedge
          ? `You mentioned ${rule.label.toLowerCase()} “${hedge.term}”. Should it be included in this project, or added later?`
          : undefined,
        priority: hedge ? "high" : undefined,
        impact: hedge ? 8 : undefined,
      })
    );
  }
  return items;
}

// ------------------------------------------------------------------- timeline

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE_PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:by|before|on|until|till|due)?\\s*\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\b(?:,?\\s*\\d{4})?`, "gi"),
  new RegExp(`\\b(?:by|before|on|until|till|due)?\\s*(?:${MONTH})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s*\\d{4})?`, "gi"),
  new RegExp(`\\b(?:by|before|until|till|in|end of|mid-?|early|late)\\s+(?:${MONTH})\\b(?:\\s+\\d{4})?`, "gi"),
  /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g,
  /\b\d{4}-\d{2}-\d{2}\b/g,
];
const DURATION = /\b(?:within|in|under|less than|no more than)\s+(\d+|a|one|two|three|four|five|six|eight|ten)\s+(days?|weeks?|months?)\b/gi;
const WEEKDAY = /\b(?:by|before|on|this|next|coming)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/gi;

export function extractTimeline(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  const taken: { start: number; end: number }[] = [];

  for (const pattern of DATE_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(ctx.text))) {
      let start = m.index;
      const raw = m[0];
      start += raw.length - raw.trimStart().length;
      const end = m.index + raw.length;
      if (taken.some((t) => overlaps(t, { start, end }))) continue;
      // "may" is usually a verb: require a capital M and a date context.
      if (/\bmay\b/.test(ctx.text.slice(start, end)) && !/\d/.test(ctx.text.slice(start, end))) continue;
      taken.push({ start, end });
      const clause = clauseAt(ctx, start);
      items.push(
        item(ctx, {
          category: "timeline",
          status: "confirmed",
          statement: `Date mentioned: ${ctx.text.slice(start, end).trim()}`,
          evidence: [ev(ctx, clause ? clause.start : start, clause ? Math.max(clause.end, end) : end)],
          decisionId: "deadline",
          note: "Check that this date refers to delivery, not to another event.",
        })
      );
    }
  }

  DURATION.lastIndex = 0;
  let d: RegExpExecArray | null;
  while ((d = DURATION.exec(ctx.text))) {
    const start = d.index;
    const end = start + d[0].length;
    if (taken.some((t) => overlaps(t, { start, end }))) continue;
    taken.push({ start, end });
    items.push(
      item(ctx, {
        category: "timeline",
        status: "confirmed",
        statement: `Timeframe: ${d[0].trim()}`,
        evidence: [ev(ctx, start, end)],
        decisionId: "deadline",
        note: "Confirm when the timeframe starts (for example, from receipt of content).",
      })
    );
  }

  // Relative or urgency wording: one Unclear deadline item carrying all quotes.
  const relative: Evidence[] = [];
  WEEKDAY.lastIndex = 0;
  let w: RegExpExecArray | null;
  while ((w = WEEKDAY.exec(ctx.text))) relative.push(ev(ctx, w.index, w.index + w[0].length));
  for (const h of ctx.vague) {
    if (h.group === "temporal" && !relative.some((r) => overlaps(r, h))) relative.push(ev(ctx, h.start, h.end));
  }
  if (relative.length) {
    relative.sort((a, b) => a.start - b.start);
    const said = relative.map((r) => `“${r.quote}”`).join(", ");
    const hasDate = items.length > 0;
    items.push(
      item(ctx, {
        category: "timeline",
        status: "unclear",
        statement: hasDate ? `Timing wording needs a firm date: ${said}` : `Deadline not stated as a date; client wrote ${said}`,
        evidence: relative,
        decisionId: "deadline",
        note: "Urgent or relative wording does not give a calendar date that both sides can plan against.",
        question: `You mentioned ${said}. What exact date do you need this by, and is that date fixed?`,
        priority: "high",
        impact: 9,
      })
    );
  }
  return items;
}

// --------------------------------------------------------------------- budget

const CURRENCY_BEFORE = /(?:₹|rs\.?|inr|\$|usd|us\$|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|lakhs?|lacs?|l|thousand|million|m)\b)?/gi;
const CURRENCY_AFTER = /\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand)?\s?(?:rupees|rs\.?|inr|dollars|usd|euros?|pounds)\b/gi;

export function extractBudget(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  const found: { start: number; end: number; currency: boolean }[] = [];
  for (const re of [CURRENCY_BEFORE, CURRENCY_AFTER]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ctx.text))) {
      const start = m.index;
      const end = start + m[0].trimEnd().length;
      if (!found.some((f) => overlaps(f, { start, end }))) found.push({ start, end, currency: true });
    }
  }
  // "budget is 40,000" without a currency.
  for (const s of ctx.sentences) {
    if (!/\b(budget|cost|price|spend|pay|quote)\b/i.test(s.text)) continue;
    const re = /\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand)?\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s.text))) {
      const start = s.start + m.index;
      const end = start + m[0].trimEnd().length;
      const value = m[0].replace(/[^\d]/g, "");
      if (value.length < 3 && !/k|lakh|lac|thousand/i.test(m[0])) continue; // skip "5 pages"
      if (!found.some((f) => overlaps(f, { start, end }))) found.push({ start, end, currency: false });
    }
  }

  for (const f of found) {
    const sentence = segmentAt(ctx.sentences, f.start);
    if (!sentence) continue;
    const isMoneyContext = f.currency || /\b(budget|cost|price|spend|pay)\b/i.test(sentence.text);
    if (!isMoneyContext) continue;
    const before = ctx.text.slice(sentence.start, f.start);
    const kw = before.search(/\b(budget|cost|price|spend|pay|quote)\b/i);
    const start = kw >= 0 ? sentence.start + kw : f.start;
    const approx = /\b(around|about|approx(?:\.|imately)?|roughly|~|flexible|more or less)\s*$/i.test(before) || /^\s*(ish|or so|odd)\b/i.test(ctx.text.slice(f.end));
    const cap = /\b(under|max(?:imum)?|up to|not more than|no more than|below|less than|within)\s*$/i.test(before);
    const amount = ctx.text.slice(f.start, f.end);
    const reasons: string[] = [];
    if (approx) reasons.push("the figure is approximate");
    if (!f.currency) reasons.push("no currency is stated");
    const status = reasons.length ? "unclear" : "confirmed";
    items.push(
      item(ctx, {
        category: "budget",
        status,
        statement: cap ? `Budget limit: up to ${amount}` : `Budget: ${amount}`,
        evidence: [ev(ctx, start, f.end)],
        decisionId: "budget",
        note: reasons.length ? `Needs confirmation because ${reasons.join(" and ")}.` : undefined,
        question: reasons.length
          ? `You mentioned a budget of ${approx ? "around " : ""}${amount}. Is this a firm limit${f.currency ? "" : ", and in which currency"}?`
          : undefined,
        priority: reasons.length ? "medium" : undefined,
        impact: reasons.length ? 6 : undefined,
      })
    );
  }

  // Budget described without a figure ("cheap", "affordable").
  if (items.length === 0) {
    const words = ctx.vague.filter((h) => h.group === "quantity" && /cheap|afford|budget|reasonable|expensive/i.test(h.term));
    if (words.length) {
      items.push(
        item(ctx, {
          category: "budget",
          status: "unclear",
          statement: `Budget described only as ${words.map((w) => `“${w.term}”`).join(", ")}`,
          evidence: words.map((w) => ev(ctx, w.start, w.end)),
          decisionId: "budget",
          question: "You mentioned keeping costs low. Do you have a budget figure or range in mind?",
          priority: "medium",
          impact: 7,
        })
      );
    }
  }
  return items;
}

// ------------------------------------------------------------ responsibilities

const ASSET =
  "logos?|content|copy|copywriting|texts?|photos?|photographs|images?|pictures?|pics|videos?|brand guidelines|brand colou?rs|colou?rs|fonts?|domain(?: name)?|hosting|menu(?: card)?|product (?:details|list|photos|images)|prices?|price list|information|details|designs?|wireframes?|figma(?: files?)?|mock-?ups?";

const ASSET_DECISION: [RegExp, string, Category][] = [
  [/logo|brand|colou?r|font/i, "branding", "content"],
  [/photo|image|picture|pics|video/i, "images", "content"],
  [/domain|hosting/i, "hosting", "constraint"],
  [/design|wireframe|figma|mock/i, "design", "content"],
  [/content|copy|text|menu|price|information|details|product/i, "copy", "content"],
];

function assetMeta(asset: string): { decisionId?: string; category: Category } {
  for (const [re, id, category] of ASSET_DECISION) if (re.test(asset)) return { decisionId: id, category };
  return { category: "content" };
}

const RESPONSIBILITY_RULES: { re: RegExp; who: "client" | "builder"; phrase: string }[] = [
  {
    re: new RegExp(`\\b(?:our|my|the)\\s+(${ASSET})\\b(?:\\s+[a-z]+){0,2}?\\s+(?:is|are)\\s+(?:already\\s+)?(?:ready|done|available|finali[sz]ed|prepared|sorted|designed)\\b`, "gi"),
    who: "client",
    phrase: "supplied by client (ready)",
  },
  {
    re: new RegExp(`\\b(?:we|i)\\s+(?:already\\s+)?(?:have|own|got)\\s+(?:a|an|the|our|my|all the)?\\s*(?:[a-z]+\\s+){0,2}?(${ASSET})\\b`, "gi"),
    who: "client",
    phrase: "already held by client",
  },
  {
    re: new RegExp(`\\b(?:we|i)(?:'ll|’ll| will| can| shall|'d| would| am going to| are going to)?\\s+(?:also\\s+)?(?:provide|send|share|supply|give|hand over|email|upload|write|prepare|arrange|forward)\\s+(?:you\\s+)?(?:the|all the|our|my|some|a few|all|any)?\\s*(?:[a-z]+\\s+){0,2}?(${ASSET})\\b`, "gi"),
    who: "client",
    phrase: "to be supplied by client",
  },
  {
    re: new RegExp(`\\b(?:you|the developer|the designer|your team)\\s+(?:will|should|can|need to|have to|must|could)?\\s*(?:also\\s+)?(?:handle|write|create|design|take care of|source|find|arrange|set up|manage|do)\\s+(?:the|all the|our|any|some)?\\s*(?:[a-z]+\\s+){0,2}?(${ASSET})\\b`, "gi"),
    who: "builder",
    phrase: "to be handled by you (the builder)",
  },
];

export function extractResponsibilities(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  const taken: { start: number; end: number }[] = [];
  for (const rule of RESPONSIBILITY_RULES) {
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(ctx.text))) {
      const start = m.index;
      let end = start + m[0].length;
      if (taken.some((t) => overlaps(t, { start, end }))) continue;
      const asset = m[1].toLowerCase();
      const meta = assetMeta(asset);
      // "I'll send photos later": supplier named, timing open.
      const after = ctx.text.slice(end, end + 30);
      const later = after.match(/^\s*(?:[a-z]+\s+){0,3}?(later|soon|at some point|eventually|next week|tomorrow|shortly)\b/i);
      const hedge = hedgeNear(ctx, start, end);
      if (later) end += later[0].length;
      taken.push({ start, end });
      const label = capitalise(asset);
      const timingOpen = (!!later && rule.phrase === "to be supplied by client") || !!hedge;
      items.push(
        item(ctx, {
          category: meta.category,
          status: timingOpen ? "unclear" : "confirmed",
          statement: `${label} ${rule.phrase}`,
          evidence: [ev(ctx, start, end)],
          decisionId: meta.decisionId,
          note: timingOpen ? "Who provides it is stated, but not when or in what form." : undefined,
          question: timingOpen ? `When will the ${asset} be ready, and roughly how many or how much should we expect?` : undefined,
          priority: timingOpen ? "medium" : undefined,
          impact: timingOpen ? 6 : undefined,
        })
      );
    }
  }
  return items;
}

// ---------------------------------------------------- technology & constraints

const TECH: [RegExp, string][] = [
  [/\bwordpress\b/i, "WordPress"],
  [/\bshopify\b/i, "Shopify"],
  [/\bwix\b/i, "Wix"],
  [/\bwebflow\b/i, "Webflow"],
  [/\bsquarespace\b/i, "Squarespace"],
  [/\breact native\b/i, "React Native"],
  [/\breact(?:\.?js)?\b(?! native)/i, "React"],
  [/\bnext\.?js\b/i, "Next.js"],
  [/\bangular\b/i, "Angular"],
  [/\bvue(?:\.?js)?\b/i, "Vue"],
  [/\bflutter\b/i, "Flutter"],
  [/\bswift\b/i, "Swift"],
  [/\bkotlin\b/i, "Kotlin"],
  [/\blaravel\b/i, "Laravel"],
  [/\bphp\b/i, "PHP"],
  [/\bdjango\b/i, "Django"],
  [/\bnode(?:\.?js)?\b/i, "Node.js"],
  [/\bfirebase\b/i, "Firebase"],
  [/\bmongo(?:db)?\b/i, "MongoDB"],
  [/\bmysql\b/i, "MySQL"],
  [/\bfigma\b/i, "Figma"],
];

export function extractConstraints(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  for (const [re, name] of TECH) {
    const m = re.exec(ctx.text);
    if (!m) continue;
    const clause = clauseAt(ctx, m.index) ?? { start: m.index, end: m.index + m[0].length, text: m[0] };
    const hedge = hedgeNear(ctx, m.index, m.index + m[0].length);
    items.push(
      item(ctx, {
        category: "constraint",
        status: hedge ? "unclear" : "confirmed",
        statement: negated(ctx, m.index) ? `Must not use ${name}` : `Technology: ${name}`,
        evidence: [ev(ctx, clause.start, clause.end)],
        decisionId: name === "Figma" ? "design" : undefined,
        note: hedge ? "Technology preference is hedged." : undefined,
      })
    );
  }

  // Platforms for apps.
  const ios = /\b(ios|iphone|apple)\b/i.exec(ctx.text);
  const android = /\bandroid\b/i.exec(ctx.text);
  const both = /\bboth (?:platforms|ios and android|android and ios)\b|\bcross[- ]platform\b/i.exec(ctx.text);
  if (both || ios || android) {
    const parts = both ? ["iOS", "Android"] : [ios && "iOS", android && "Android"].filter(Boolean) as string[];
    const evs = [both, ios, android].filter((x): x is RegExpExecArray => !!x).map((x) => ev(ctx, x.index, x.index + x[0].length));
    const unique = evs.filter((e, i) => !evs.slice(0, i).some((p) => overlaps(p, e)));
    const hedge = hedgeNear(ctx, unique[0].start, unique[0].end);
    items.push(
      item(ctx, {
        category: "constraint",
        status: hedge ? "unclear" : "confirmed",
        statement: `Platform: ${parts.join(" and ")}`,
        evidence: unique,
        decisionId: "platforms",
      })
    );
  }

  // Mobile-friendly / responsive.
  const resp = /\b(responsive|mobile[- ]friendly|mobile[- ]responsive|works? (?:well )?on (?:phones?|mobile)|mobile (?:and|&) desktop)\b/i.exec(ctx.text);
  if (resp && ctx.type !== "mobile_app") {
    items.push(
      item(ctx, {
        category: "constraint",
        status: "confirmed",
        statement: "Mobile-friendly (responsive) layout",
        evidence: [ev(ctx, resp.index, resp.index + resp[0].length)],
        decisionId: "devices",
      })
    );
  }

  // Colours: "colours should be blue and gold".
  for (const s of ctx.sentences) {
    if (!/\b(colou?rs?|theme|palette)\b/i.test(s.text)) continue;
    const colours = s.text.match(/\b(red|blue|green|black|white|gold(?:en)?|pink|purple|orange|yellow|brown|beige|gr[ae]y|navy|teal|maroon|cream|pastel|silver)\b/gi);
    if (!colours) continue;
    items.push(
      item(ctx, {
        category: "style",
        status: "confirmed",
        statement: `Colours: ${[...new Set(colours.map((c) => c.toLowerCase()))].join(", ")}`,
        evidence: [ev(ctx, s.start, s.end)],
        decisionId: "branding",
      })
    );
  }
  return items;
}

// ----------------------------------------------------------------- brand name

export function extractBrandName(ctx: ExtractContext): Item[] {
  const m = /\b(?:called|named|name is|brand name is)\s+["“']?([A-Z0-9][\w'’&-]*(?:[ \t]+[A-Z0-9][\w'’&-]*){0,3})/.exec(ctx.text);
  if (!m) return [];
  const name = m[1].replace(/[.,]+$/, "");
  const start = m.index;
  const end = m.index + m[0].length - (m[1].length - name.length);
  return [
    item(ctx, {
      category: "content",
      status: "confirmed",
      statement: `Brand name: ${name}`,
      evidence: [ev(ctx, start, end)],
      decisionId: "brandname",
    }),
  ];
}

// ----------------------------------------------------------------- quantities

const QTY_WORD = "\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|unlimited";
const QUANTITY_RULES: { re: RegExp; category: Category; decisionId?: string; label: (n: string, noun: string) => string }[] = [
  { re: new RegExp(`\\b(${QTY_WORD})\\s+(rounds? of (?:revisions?|changes|edits|feedback)|revisions?|changes)\\b`, "gi"), category: "acceptance", decisionId: "acceptance", label: (n) => `${capitalise(n)} rounds of revisions` },
  { re: new RegExp(`\\b(${QTY_WORD})\\s+((?:logo |design )?(?:concepts?|options?|variations?))\\b`, "gi"), category: "acceptance", decisionId: "concepts", label: (n, noun) => `${capitalise(n)} ${noun}` },
  { re: new RegExp(`\\b(${QTY_WORD})\\s+((?:blog |instagram |social media |linkedin )?(?:posts?|articles?|blogs?|videos?|reels?|emails?))\\b`, "gi"), category: "deliverable", decisionId: "quantity", label: (n, noun) => `${capitalise(n)} ${noun}` },
  { re: new RegExp(`\\b(${QTY_WORD})\\s+(products?|items?|dishes)\\b`, "gi"), category: "content", label: (n, noun) => `${capitalise(n)} ${noun} to list` },
  { re: new RegExp(`\\b(${QTY_WORD})\\s+(languages?)\\b`, "gi"), category: "feature", label: (n, noun) => `${capitalise(n)} ${noun}` },
  { re: new RegExp(`\\b(${QTY_WORD})\\s+(users|employees|staff|students|customers|people)\\b`, "gi"), category: "constraint", decisionId: "scale", label: (n, noun) => `About ${n} ${noun}` },
];

export function extractQuantities(ctx: ExtractContext): Item[] {
  const items: Item[] = [];
  for (const rule of QUANTITY_RULES) {
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(ctx.text))) {
      const start = m.index;
      const end = start + m[0].length;
      const approx = ctx.vague.find((h) => h.group === "quantity" && h.end <= start && start - h.end <= 3);
      const hedge = hedgeNear(ctx, start, end);
      items.push(
        item(ctx, {
          category: rule.category,
          status: approx || hedge ? "unclear" : "confirmed",
          statement: rule.label(m[1].toLowerCase(), m[2].toLowerCase()),
          evidence: [ev(ctx, approx ? approx.start : start, end)],
          decisionId: rule.decisionId,
        })
      );
    }
  }
  return items;
}

// ------------------------------------------------------- leftover vague terms

export function extractVagueLeftovers(ctx: ExtractContext, covered: Item[]): Item[] {
  const items: Item[] = [];
  const isCovered = (h: LexiconHit) => covered.some((it) => it.evidence.some((e) => overlaps(e, h)));

  // Subjective style words become one "style" item.
  const subjective = ctx.vague.filter((h) => h.group === "subjective" && !isCovered(h));
  if (subjective.length) {
    const terms = [...new Set(subjective.map((s) => s.term.toLowerCase()))];
    const said = terms.slice(0, 5).map((t) => `“${t}”`).join(", ");
    const noun = ctx.type === "mobile_app" ? "app" : ctx.type === "branding" ? "design" : ctx.type === "website" ? "website" : "result";
    items.push(
      item(ctx, {
        category: "style",
        status: "unclear",
        statement: `Look and quality described only as ${said}`,
        evidence: subjective.slice(0, 6).map((h) => ev(ctx, h.start, h.end)),
        decisionId: "style",
        note: "Subjective words mean different things to different people. Reference examples turn them into something both sides can check.",
        question: `You described the ${noun} as ${said}. Could you share two or three examples you like, and say what you like about each?`,
        priority: "medium",
        impact: 6,
      })
    );
  }

  // Hedges, open lists and unspecified quantities each become an Unclear item.
  for (const h of ctx.vague) {
    if (h.group === "subjective" || h.group === "temporal" || isCovered(h)) continue;
    if (h.group === "quantity" && /cheap|afford|budget|reasonable|expensive|around|about|approx|roughly|ish/i.test(h.term)) continue;
    const clause = clauseAt(ctx, h.start);
    const sentence = segmentAt(ctx.sentences, h.start);
    if (!clause || !sentence) continue;
    // One item per sentence: "Maybe a diet section too, not sure yet" is one point.
    if (items.some((it) => it.evidence.some((e) => overlaps(e, sentence)))) continue;
    const snippet = truncate(clause.text, 90);
    const openList = /etc|and so on|and more|and stuff|things like that/i.test(h.term);
    const deferred = /later|some point|eventually|future|down the line/i.test(h.term);
    let statement: string;
    let question: string;
    let impact = 5;
    let priority: Priority = "medium";
    let decisionId: string | undefined;
    if (openList) {
      statement = `Open-ended list: “${snippet}”`;
      question = `You wrote “${snippet}”. Could you list every item you need, so nothing is missed?`;
      impact = 6;
    } else if (deferred) {
      statement = `Deferred item with no date: “${snippet}”`;
      question = `You wrote “${snippet}”. Is this part of the current project, or a later phase?`;
      priority = "low";
      impact = 4;
    } else if (h.group === "quantity") {
      statement = `Quantity not specified: “${snippet}”`;
      question = `You wrote “${snippet}”. Could you give an exact number?`;
      decisionId = QUANTITY_DECISIONS.find(([re]) => re.test(clause.text))?.[1];
    } else {
      statement = `Uncommitted wording: “${snippet}”`;
      question = `You wrote “${snippet}”. Should this be included in the project: yes or no?`;
    }
    items.push(
      item(ctx, {
        category: "other",
        status: "unclear",
        statement,
        evidence: [ev(ctx, clause.start, clause.end)],
        note: h.reason,
        question,
        priority,
        impact,
        decisionId,
      })
    );
  }
  return items;
}

const QUANTITY_DECISIONS: [RegExp, string][] = [
  [/\b(options?|concepts?|variations?|designs?)\b/i, "concepts"],
  [/\b(pages?|sections?)\b/i, "pages"],
  [/\b(screens?)\b/i, "screens"],
  [/\b(posts?|articles?|videos?|reels?|blogs?)\b/i, "quantity"],
  [/\b(photos?|images?|pictures?)\b/i, "images"],
  [/\b(revisions?|changes|rounds?)\b/i, "acceptance"],
];
