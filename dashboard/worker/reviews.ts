import type { Env } from "./env.ts";
import { api, repoPath } from "./github.ts";

// The checks that decide whether an entry is ready to merge, and whether it went live
const BUILD = { app: "github-actions", name: "build" };
const DEPLOY = { app: "cloudflare-workers-and-pages", name: "Workers Builds: portfolio" };

export interface Review {
  number: number;
  url: string;
  state: "open" | "merged";
  /** The commit whose checks matter: the draft while open, the result once merged */
  commit: string;
}

export type BuildState = "running" | "passed" | "failed";

export interface Build {
  /** Whether it can be merged while open, or whether it is live once merged */
  state: BuildState;
  checks: { name: string; state: BuildState; url: string | null }[];
  /** This entry's branch on the site, before it is merged */
  previewUrl: string | null;
}

/**
 * The entry's open pull request, or else the merged one that the branch ended with.
 * `branchHead` is undefined once the branch has been deleted.
 */
export async function findReview(env: Env, token: string, branch: string, branchHead: string | undefined): Promise<Review | null> {
  const query = new URLSearchParams({ state: "all", base: env.GITHUB_BRANCH, head: `${env.GITHUB_OWNER}:${branch}`, per_page: "20" });
  const found: any[] = await api(env, `${repoPath(env)}/pulls?${query}`, token);
  // Anyone can open a pull request from a copy of a public repository, with any branch name
  const repository = `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`.toLowerCase();
  const own = found.filter((pull) => pull.head.ref === branch && pull.head.repo?.full_name.toLowerCase() === repository);

  const open = own.find((pull) => pull.state === "open");
  if (open) return { number: open.number, url: open.html_url, state: "open", commit: branchHead ?? open.head.sha };
  const merged = own.find((pull) => pull.merged_at);
  if (!merged || (branchHead && merged.head.sha !== branchHead)) return null;
  return { number: merged.number, url: merged.html_url, state: "merged", commit: merged.merge_commit_sha };
}

function checkState({ status, conclusion }: { status: string; conclusion: string | null }): BuildState {
  if (status !== "completed") return "running";
  return ["success", "neutral", "skipped"].includes(conclusion ?? "") ? "passed" : "failed";
}

export async function readBuild(env: Env, token: string, review: Review): Promise<Build> {
  const [{ check_runs: runs }, previewUrl] = await Promise.all([
    api(env, `${repoPath(env)}/commits/${review.commit}/check-runs?per_page=100`, token),
    review.state === "open" ? findPreview(env, token, review) : null,
  ]);
  const checks = runs.map((run: any) => ({ name: run.name as string, state: checkState(run), url: run.details_url as string | null }));
  // A check that hasn't started isn't listed at all, so "nothing failed" isn't enough
  const needed = review.state === "open" ? BUILD : DEPLOY;
  const main = runs.filter((run: any) => run.name === needed.name && run.app?.slug === needed.app).map(checkState);

  let state: BuildState = "running";
  // Once merged, only the deployment matters
  const relevant: BuildState[] = review.state === "open" ? checks.map((check: Build["checks"][number]) => check.state) : main;
  if (relevant.includes("failed")) state = "failed";
  else if (main.length && !relevant.includes("running")) state = "passed";
  return { state, checks, previewUrl };
}

/** Cloudflare announces a branch's preview address in a comment. */
async function findPreview(env: Env, token: string, { number, commit }: Review): Promise<string | null> {
  const comments: any[] = await api(env, `${repoPath(env)}/issues/${number}/comments?per_page=100`, token);
  // Others can comment too, so check who wrote it and that the address belongs to this site
  const comment = comments.find(({ user }) => user?.type === "Bot" && user.login === `${DEPLOY.app}[bot]`);
  if (!comment?.body.includes(`<td>${commit.slice(0, 7)}</td>`)) return null;
  const host = new URL(env.SITE_URL).host;
  const links: string[] = comment.body.match(/https:\/\/[a-z0-9.-]+/g) ?? [];
  return links.find((link) => link.endsWith(`-${host}`) && /^https:\/\/[a-z0-9]+-/.test(link)) ?? null;
}
