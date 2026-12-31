export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SITE_URL: string;
  WRITE_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };

  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  GITHUB_APP_ID: string;
  GITHUB_INSTALLATION_ID: string;
  /** Secret: the GitHub App's key in PKCS#8 format */
  GITHUB_PRIVATE_KEY: string;
  /** Only set by the local fake GitHub */
  GITHUB_API?: string;
}

/** What the Cloudflare version needs as well. */
export interface AccessEnv extends Env {
  /** For example https://your-team.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string;
  /** The Access application's audience (AUD) tag */
  ACCESS_AUD: string;
  /** Secret, because the repository is public: the only account that may sign in */
  ALLOWED_EMAIL: string;
}
