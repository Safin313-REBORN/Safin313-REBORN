// Reads public GitHub data via the GraphQL API and saves it to profile/data/github.json.
// With no GITHUB_TOKEN, prints a message and exits 0 (render.mjs falls back to sample data).
import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFile } from "node:fs/promises";

const __dirname = dirname(fileURLToPath(import.meta.url));
const configPath = join(__dirname, "config.json");
const outPath = join(__dirname, "data", "github.json");

const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log("[fetch] No GITHUB_TOKEN set — skipping live fetch, render.mjs will use sample data.");
  process.exit(0);
}

const config = JSON.parse(await readFile(configPath, "utf-8"));
const username = config.username;

const query = `
query($login: String!) {
  user(login: $login) {
    name
    createdAt
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    pullRequests(first: 1) { totalCount }
    issues(first: 1) { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

export function computeStreaks(days, todayStr) {
  let longest = 0, longestStart = null, longestEnd = null;
  let run = 0, runStart = null;
  for (const d of days) {
    if (d.contributionCount > 0) {
      if (run === 0) runStart = d.date;
      run++;
      if (run > longest) { longest = run; longestStart = runStart; longestEnd = d.date; }
    } else run = 0;
  }
  // current streak: walk back from today; an empty today does not break it yet
  let i = days.length - 1;
  if (i >= 0 && days[i].date === todayStr && days[i].contributionCount === 0) i--;
  let current = 0;
  for (; i >= 0 && days[i].contributionCount > 0; i--) current++;
  return { current, longest, longestStart, longestEnd };
}

async function run() {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": `${username}-profile-cards`,
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (!res.ok) {
    console.log(`[fetch] GitHub API returned ${res.status} — skipping, render.mjs will use sample data.`);
    process.exit(0);
  }

  const json = await res.json();
  if (json.errors) {
    console.log("[fetch] GraphQL errors:", JSON.stringify(json.errors));
    process.exit(0);
  }

  const user = json.data.user;

  // Aggregate languages by byte size across all owned public repos.
  const langTotals = new Map();
  let totalStars = 0;
  for (const repo of user.repositories.nodes) {
    totalStars += repo.stargazerCount;
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      const cur = langTotals.get(name) || { size: 0, color: edge.node.color || "#999" };
      cur.size += edge.size;
      langTotals.set(name, cur);
    }
  }
  const totalBytes = [...langTotals.values()].reduce((a, b) => a + b.size, 0) || 1;
  const languages = [...langTotals.entries()]
    .map(([name, v]) => ({ name, color: v.color, percent: (v.size / totalBytes) * 100 }))
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 10);

  // ---- All-time streaks: pull each calendar year since the account was created ----
  const created = new Date(user.createdAt);
  const now = new Date();
  const calQuery = `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`;
  const byDate = new Map();
  for (let y = created.getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
    const from = new Date(Date.UTC(y, 0, 1));
    const to = y === now.getUTCFullYear() ? now : new Date(Date.UTC(y, 11, 31, 23, 59, 59));
    const r = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": `${username}-profile-cards` },
      body: JSON.stringify({ query: calQuery, variables: { login: username, from: from.toISOString(), to: to.toISOString() } }),
    });
    const j = await r.json();
    const weeks = j?.data?.user?.contributionsCollection?.contributionCalendar?.weeks || [];
    for (const w of weeks) for (const d of w.contributionDays) byDate.set(d.date, d.contributionCount);
  }
  const allDays = [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, contributionCount]) => ({ date, contributionCount }));
  const streaks = computeStreaks(allDays, now.toISOString().slice(0, 10));
  const totalAllTime = allDays.reduce((n, d) => n + d.contributionCount, 0);

  // the card shows the most recent 53 weeks of squares
  const calendar = user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);

  const data = {
    fetchedAt: new Date().toISOString(),
    sample: false,
    user: {
      name: user.name,
      followers: user.followers.totalCount,
      repos: user.repositories.totalCount,
      stars: totalStars,
      commits: user.contributionsCollection.totalCommitContributions,
      pullRequests: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
    },
    languages,
    streak: {
      totalContributions: totalAllTime || user.contributionsCollection.contributionCalendar.totalContributions,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      longestStart: streaks.longestStart,
      longestEnd: streaks.longestEnd,
    },
    calendar,
  };

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(data, null, 2));
  console.log(`[fetch] Saved live data to ${outPath}`);
}

run().catch((err) => {
  console.log("[fetch] Error fetching data, falling back to sample data:", err.message);
  process.exit(0);
});
