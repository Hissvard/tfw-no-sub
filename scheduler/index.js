/**
 * Starts the catalog update on GitHub every 30 minutes (see wrangler.toml).
 * GitHub's own schedule runs hours late or not at all when it is busy; Cloudflare's cron runs on time.
 * GITHUB_TOKEN is a fine-grained token for the repository with "Actions: Read and write".
 */
export default {
    async scheduled(event, env) {
        const response = await fetch(`https://api.github.com/repos/${env.REPO}/actions/workflows/site.yml/dispatches`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${env.GITHUB_TOKEN}`,
                Accept: 'application/vnd.github+json',
                'User-Agent': 'tfwnosub-scheduler',
            },
            body: JSON.stringify({ ref: 'master', inputs: { scheduled: 'true' } }),
        });
        if (!response.ok) {
            throw new Error(`GitHub answered ${response.status}: ${await response.text()}`);
        }
    },
};
