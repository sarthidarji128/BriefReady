// Project-type classification and decision maps.
//
// A decision map lists the choices that drive cost, timeline and sign-off for
// a type of project. Any decision the request does not settle becomes a
// Missing item and a question. This is how BriefReady detects what the client
// never said, which pure text extraction cannot do.

import type { Category, Priority, ProjectType } from "./types";

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  website: "Website",
  mobile_app: "Mobile app",
  web_app: "Web application",
  branding: "Branding / design",
  content: "Content / marketing",
  general: "General project",
};

const TYPE_SIGNALS: Record<Exclude<ProjectType, "general">, RegExp[]> = {
  website: [
    /\bweb ?sites?\b/i,
    /\blanding pages?\b/i,
    /\bweb ?pages?\b/i,
    /\bhome ?page\b/i,
    /\bportfolio site\b/i,
    /\bonline (store|shop)\b/i,
    /\be-?commerce\b/i,
    /\b(wordpress|shopify|wix|squarespace|webflow)\b/i,
    /\bsite\b/i,
  ],
  mobile_app: [
    /\bmobile apps?\b/i,
    /\b(ios|android|iphone)\b/i,
    /\b(play store|app store)\b/i,
    /\bapps?\b/i,
    /\b(flutter|react native|swift|kotlin)\b/i,
  ],
  web_app: [
    /\bweb ?app(lication)?s?\b/i,
    /\bdashboards?\b/i,
    /\bportal\b/i,
    /\bsaas\b/i,
    /\badmin panel\b/i,
    /\b(crm|erp|lms|inventory system|management system)\b/i,
    /\bplatform\b/i,
    /\bsoftware\b/i,
  ],
  branding: [
    /\blogos?\b/i,
    /\bbrand(ing| identity)?\b/i,
    /\b(business cards?|flyers?|posters?|brochures?|packaging|banners?|letterhead)\b/i,
    /\bvisual identity\b/i,
  ],
  content: [
    /\b(blog posts?|articles?|copywriting|captions?)\b/i,
    /\bsocial media (posts?|content|campaign|marketing)\b/i,
    /\b(reels?|videos?|youtube|instagram posts?)\b/i,
    /\b(newsletter|email campaign|ad copy|seo content)\b/i,
    /\b(write|writer|writing|content writer)\b/i,
    /\b(linkedin|twitter|tiktok)\b/i,
  ],
};

// A strong signal outweighs generic words like "app" or "site".
const STRONG: Record<Exclude<ProjectType, "general">, RegExp> = {
  website: /\b(web ?sites?|landing pages?|online (store|shop)|e-?commerce)\b/i,
  mobile_app: /\b(mobile apps?|ios|android|play store|app store)\b/i,
  web_app: /\b(web ?app(lication)?s?|dashboards?|saas|admin panel|portal)\b/i,
  branding: /\b(logos?|branding|brand identity)\b/i,
  content: /\b(blog posts?|social media (posts?|content|campaign)|copywriting|newsletter)\b/i,
};

export interface Classification {
  type: ProjectType;
  /** The phrase that triggered the classification (used as evidence). */
  matched?: { text: string; start: number; end: number };
}

export function classifyProject(text: string): Classification {
  let best: ProjectType = "general";
  let bestScore = 0;
  let matched: Classification["matched"];
  for (const type of Object.keys(TYPE_SIGNALS) as Exclude<ProjectType, "general">[]) {
    let score = 0;
    let firstMatch: Classification["matched"];
    for (const re of TYPE_SIGNALS[type]) {
      const m = re.exec(text);
      if (m) {
        score += 1;
        if (!firstMatch || m.index < firstMatch.start) {
          firstMatch = { text: m[0], start: m.index, end: m.index + m[0].length };
        }
      }
    }
    const strong = STRONG[type].exec(text);
    if (strong) {
      score += 3;
      firstMatch = { text: strong[0], start: strong.index, end: strong.index + strong[0].length };
    }
    if (score > bestScore) {
      best = type;
      bestScore = score;
      matched = firstMatch;
    }
  }
  return { type: best, matched };
}

export interface Decision {
  id: string;
  label: string;
  category: Category;
  priority: Priority;
  /** 1-10: effect on cost, timeline or acceptance if left unresolved. */
  impact: number;
  question: string;
  why: string;
  /** The decision counts as addressed if the request matches any of these. */
  addressedBy: RegExp[];
  /** Optional condition: only include the decision when this matches the request. */
  onlyIf?: RegExp;
  /** The decision also counts as addressed when any confirmed item has this category. */
  addressedByCategory?: Category;
}

const deadline = (noun: string): Decision => ({
  id: "deadline",
  label: "Deadline / launch date",
  category: "timeline",
  priority: "high",
  impact: 9,
  question: `What date does the ${noun} need to be ready, and is that date fixed?`,
  why: "Without a date, the schedule and the price cannot be planned.",
  addressedBy: [],
});

const budget: Decision = {
  id: "budget",
  label: "Budget",
  category: "budget",
  priority: "medium",
  impact: 7,
  question: "Do you have a budget range in mind for this project?",
  why: "The budget decides how much of the scope is realistic.",
  addressedBy: [/\bbudget\b/i, /[₹$€£]\s?\d/, /\b(rs\.?|inr|usd|eur|gbp|rupees|dollars)\s?\d/i, /\d\s?(rs|inr|usd|rupees|dollars|k)\b/i],
};

const acceptance: Decision = {
  id: "acceptance",
  label: "Revisions and sign-off",
  category: "acceptance",
  priority: "high",
  impact: 8,
  question: "How many rounds of revisions should be included, and who gives the final approval?",
  why: "Without an agreed definition of done, the project has no clear end.",
  addressedBy: [/\brevisions?\b/i, /\brounds?\b/i, /\bsign[- ]?off\b/i, /\bapprov(e|al)\b/i, /\bdone when\b/i, /\bacceptance\b/i],
};

const DECISIONS: Record<ProjectType, Decision[]> = {
  website: [
    {
      id: "pages",
      label: "Page list",
      category: "page",
      priority: "high",
      impact: 9,
      question: "Which pages should the website include (for example Home, About, Services, Contact)?",
      why: "The number of pages is the main driver of design and build effort.",
      addressedBy: [/\bpages?\b/i, /\bsections?\b/i, /\bone[- ]pager\b/i],
    },
    deadline("website"),
    {
      id: "copy",
      label: "Text content (copywriting)",
      category: "content",
      priority: "high",
      impact: 8,
      question: "Who will write the text for each page: you, or should copywriting be included?",
      why: "Missing text is one of the most common reasons website launches slip.",
      addressedBy: [/\b(content|copy|copywriting|text|wording|write[- ]?ups?)\b/i],
    },
    {
      id: "payments",
      label: "Payments and order handling",
      category: "feature",
      priority: "high",
      impact: 8,
      question: "Which payment methods should customers be able to use, and how should new orders reach you?",
      why: "Online payments add integration, security and testing work.",
      addressedBy: [/\b(razorpay|stripe|paypal|upi|paytm|cash on delivery|cod|payment gateway|card payments?)\b/i],
      onlyIf: /\b(orders?|ordering|payments?|pay online|checkout|cart|e-?commerce|online (store|shop)|sell)\b/i,
    },
    {
      id: "booking",
      label: "Booking rules",
      category: "feature",
      priority: "high",
      impact: 7,
      question: "How should bookings work: what can be booked, which time slots, and should bookings be paid in advance?",
      why: "Booking logic varies enormously in complexity.",
      addressedBy: [/\b(time ?slots?|calendly|availability|deposit)\b/i],
      onlyIf: /\b(book(ing)?s?|appointments?|reservations?|reserve)\b/i,
    },
    budget,
    {
      id: "images",
      label: "Photos and images",
      category: "content",
      priority: "medium",
      impact: 6,
      question: "Will you provide photos and images, or should stock images be sourced?",
      why: "Image sourcing changes cost and can delay the design.",
      addressedBy: [/\b(photos?|images?|pictures?|pics|imagery|visuals|photography)\b/i],
    },
    {
      id: "branding",
      label: "Logo and brand assets",
      category: "content",
      priority: "medium",
      impact: 5,
      question: "Do you have a logo, brand colours and fonts that the site should use?",
      why: "Without brand assets, visual design has to start from scratch.",
      addressedBy: [/\b(logo|brand(ing)?|colou?rs?|fonts?|style ?guide|guidelines)\b/i],
    },
    {
      id: "hosting",
      label: "Domain and hosting",
      category: "constraint",
      priority: "medium",
      impact: 6,
      question: "Do you already own a domain name and hosting, or should these be set up for you?",
      why: "Domain and hosting carry ongoing costs and ownership questions.",
      addressedBy: [/\b(domain|hosting|hosted|server|godaddy|hostinger|vercel|netlify)\b/i, /\.(com|in|org|net|co)\b/i],
    },
    {
      id: "updates",
      label: "Updates after launch",
      category: "constraint",
      priority: "medium",
      impact: 6,
      question: "After launch, will you need to update content yourself (for example menus, prices or posts)?",
      why: "Self-editing needs a content management system, which changes the build.",
      addressedBy: [/\b(maintenance|maintain|cms|update (it|the site|content)|edit (it|content) (myself|ourselves)|admin)\b/i],
    },
    acceptance,
    {
      id: "devices",
      label: "Mobile support",
      category: "constraint",
      priority: "low",
      impact: 4,
      question: "Should the site be optimised for mobile phones as well as desktop computers?",
      why: "Most visitors now arrive on phones; confirm it is expected.",
      addressedBy: [/\b(mobile|responsive|phones?|devices?|tablets?)\b/i],
    },
  ],
  mobile_app: [
    {
      id: "platforms",
      label: "Platforms (iOS / Android)",
      category: "constraint",
      priority: "high",
      impact: 9,
      question: "Should the app run on iOS, Android, or both?",
      why: "Each platform adds build, testing and store-review work.",
      addressedBy: [/\b(ios|android|iphone|both platforms|cross[- ]platform|flutter|react native)\b/i],
    },
    {
      id: "screens",
      label: "Core screens and features",
      category: "feature",
      priority: "high",
      impact: 9,
      question: "What are the main things a user must be able to do in the first version of the app?",
      why: "The feature list defines the size of the project.",
      addressedByCategory: "feature",
      addressedBy: [/\b(screens?|features?|users? (can|should|must|will)|should (let|allow))\b/i],
    },
    deadline("app"),
    budget,
    {
      id: "accounts",
      label: "User accounts and data",
      category: "feature",
      priority: "high",
      impact: 7,
      question: "Will users need to sign up and log in, and what data does the app need to store?",
      why: "Accounts and data storage require a backend and add security work.",
      addressedBy: [/\b(log ?in|sign ?up|accounts?|register|profiles?|backend|database|firebase)\b/i],
    },
    {
      id: "design",
      label: "Design source",
      category: "content",
      priority: "medium",
      impact: 6,
      question: "Do you already have designs or wireframes, or should the app design be included?",
      why: "Designing from scratch is a significant share of the work.",
      addressedBy: [/\b(figma|designs?|wireframes?|mock-?ups?|prototype|ui)\b/i],
    },
    {
      id: "store",
      label: "App store publishing",
      category: "constraint",
      priority: "medium",
      impact: 5,
      question: "Who will own the App Store and Play Store developer accounts and handle publishing?",
      why: "Store accounts, fees and review add time and cost.",
      addressedBy: [/\b(play store|app store|publish(ing)?|developer account)\b/i],
    },
    acceptance,
    {
      id: "updates",
      label: "Maintenance after launch",
      category: "constraint",
      priority: "low",
      impact: 4,
      question: "Will you need ongoing maintenance and updates after the app is released?",
      why: "OS updates break apps; maintenance should be agreed up front.",
      addressedBy: [/\b(maintenance|maintain|support|updates)\b/i],
    },
  ],
  web_app: [
    {
      id: "users",
      label: "User roles",
      category: "feature",
      priority: "high",
      impact: 8,
      question: "Who will use the system (for example admins, staff, customers), and what can each role do?",
      why: "Roles and permissions shape the data model and every screen.",
      addressedBy: [/\b(roles?|admins?|staff|employees|managers?|customers?|students?|teachers?|users?)\b/i],
    },
    {
      id: "workflows",
      label: "Core workflows",
      category: "feature",
      priority: "high",
      impact: 9,
      question: "What are the three to five most important tasks users must complete in the first version?",
      why: "The core workflows define the minimum viable scope.",
      addressedByCategory: "feature",
      addressedBy: [/\b(features?|workflows?|should (let|allow)|users? (can|should|must|will)|track|manage|create|generate|reports?)\b/i],
    },
    deadline("system"),
    budget,
    {
      id: "data",
      label: "Existing data and integrations",
      category: "constraint",
      priority: "high",
      impact: 7,
      question: "Does the system need to import existing data or connect to other tools (spreadsheets, payment, email)?",
      why: "Integrations and data migration are frequent sources of hidden effort.",
      addressedBy: [/\b(excel|spreadsheets?|google sheets|import|integrat(e|ion)|api|existing (data|system)|tally|quickbooks)\b/i],
    },
    {
      id: "scale",
      label: "Expected number of users",
      category: "constraint",
      priority: "medium",
      impact: 5,
      question: "Roughly how many people will use the system, and how many at the same time?",
      why: "Scale affects hosting and architecture choices.",
      addressedBy: [/\b\d+\s*(users|people|employees|students|customers)\b/i],
    },
    {
      id: "hosting",
      label: "Hosting and ownership",
      category: "constraint",
      priority: "medium",
      impact: 5,
      question: "Where should the system be hosted, and who will own the accounts and code?",
      why: "Ownership and hosting have long-term cost and access implications.",
      addressedBy: [/\b(host(ing|ed)?|server|cloud|aws|azure|vercel|on[- ]premise)\b/i],
    },
    acceptance,
  ],
  branding: [
    {
      id: "deliverables",
      label: "Exact deliverables",
      category: "deliverable",
      priority: "high",
      impact: 8,
      question: "Which items do you need exactly (for example logo, colour palette, business card, social media kit)?",
      why: "Each additional asset adds design time.",
      addressedBy: [/\b(business cards?|flyers?|posters?|palette|style ?guide|social media kit|letterhead|packaging|brochure)\b/i],
    },
    {
      id: "concepts",
      label: "Number of initial concepts",
      category: "acceptance",
      priority: "medium",
      impact: 6,
      question: "How many initial design concepts would you like to choose from?",
      why: "Concept count is a major driver of design effort.",
      addressedBy: [/\b(\d+|one|two|three|four|five)\s+(concepts?|options?|variations?|designs?)\b/i],
    },
    {
      id: "brandname",
      label: "Brand name and tagline",
      category: "content",
      priority: "medium",
      impact: 5,
      question: "What exact brand name (and tagline, if any) should appear in the design?",
      why: "Text in a logo must be final before design starts.",
      addressedBy: [/\b(called|named|name is|tagline|slogan)\b/i],
    },
    {
      id: "usage",
      label: "Where it will be used",
      category: "constraint",
      priority: "medium",
      impact: 5,
      question: "Where will the design be used: print, website, signage, social media?",
      why: "Usage decides the file formats and size variations needed.",
      addressedBy: [/\b(print|signage|website|social media|instagram|packaging|merch|t-?shirts?)\b/i],
    },
    {
      id: "files",
      label: "File formats",
      category: "deliverable",
      priority: "low",
      impact: 4,
      question: "Which file formats do you need (for example PNG, SVG, PDF, source files)?",
      why: "Source files and vector formats are often assumed but not agreed.",
      addressedBy: [/\b(png|svg|pdf|ai|eps|vector|source files?|psd)\b/i],
    },
    deadline("design"),
    budget,
    acceptance,
  ],
  content: [
    {
      id: "quantity",
      label: "Number of pieces",
      category: "deliverable",
      priority: "high",
      impact: 8,
      question: "How many pieces of content do you need, and over what period?",
      why: "Volume is the main driver of cost.",
      addressedBy: [/\b\d+\s*(posts?|articles?|blogs?|videos?|reels?|emails?|pieces?)\b/i, /\b(per|a|every)\s+(week|month|day)\b/i],
    },
    {
      id: "channels",
      label: "Channels / platforms",
      category: "constraint",
      priority: "high",
      impact: 7,
      question: "Which platforms is the content for (for example Instagram, LinkedIn, your blog)?",
      why: "Each channel has different formats and sizes.",
      addressedBy: [/\b(instagram|linkedin|facebook|twitter|x\.com|youtube|blog|tiktok|website|email)\b/i],
    },
    {
      id: "tone",
      label: "Tone of voice and audience",
      category: "style",
      priority: "medium",
      impact: 6,
      question: "Who is the audience, and what tone should the content use (formal, friendly, playful)?",
      why: "Tone and audience shape every piece of writing.",
      addressedBy: [/\b(tone|voice|audience|target|for (students|parents|customers|businesses))\b/i],
    },
    {
      id: "topics",
      label: "Topics and key messages",
      category: "content",
      priority: "medium",
      impact: 6,
      question: "Which topics, products or key messages should the content cover?",
      why: "Without topics, research time balloons.",
      addressedBy: [/\b(topics?|about our|keywords?|messages?|products?|campaign)\b/i],
    },
    {
      id: "posting",
      label: "Who publishes",
      category: "constraint",
      priority: "low",
      impact: 4,
      question: "Should the content only be created, or also scheduled and published for you?",
      why: "Publishing and account management are separate pieces of work.",
      addressedBy: [/\b(post(ing)? it|publish|schedul(e|ing)|manage (our|the) (account|page))\b/i],
    },
    deadline("content"),
    budget,
    acceptance,
  ],
  general: [
    {
      id: "deliverables",
      label: "Deliverables",
      category: "deliverable",
      priority: "high",
      impact: 9,
      question: "What exactly should be delivered at the end of the project?",
      why: "The request does not name a concrete deliverable.",
      addressedBy: [],
    },
    deadline("work"),
    budget,
    {
      id: "inputs",
      label: "Materials from the client",
      category: "content",
      priority: "medium",
      impact: 6,
      question: "What materials or information will you provide, and when?",
      why: "Waiting on inputs is a common cause of delay.",
      addressedBy: [/\b(provide|send|share|have (a|the|our))\b/i],
    },
    acceptance,
  ],
};

export function decisionsFor(type: ProjectType, text: string): Decision[] {
  return DECISIONS[type].filter((d) => !d.onlyIf || d.onlyIf.test(text));
}
