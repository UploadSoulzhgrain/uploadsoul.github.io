# UploadSoul main website release

Repository UploadSoulzhgrain/uploadsoul.github.io. The rollback site is Vercel uploadsouls-projects/uploadsoul-github-io. Only www.uploadsoul.com and uploadsoul.com are in scope.

Build with Node 24, npm ci and npm run build -- --sourcemap false. Set only the original public VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY at build time. Run node stage-cloudflare.mjs from a clean workspace. Never publish raw dist, credentials or maps. Use Wrangler 4.177.0. Run node --test worker-stream.test.mjs and node verify-cloudflare.mjs against the loopback server on port 8796. For remote tests provide PREVIEW_KEY via the process environment and the exact protected preview URL as argument.

Keep PREVIEW_KEY and provider credentials in Workers Secrets. Never forward the preview header upstream. GENERAL_CHAT_PROVIDER controls the general chat override. Without siliconflow, /api/chat uses Azure. Archived Azure OpenAI endpoint failed DNS validation. Profile requests enter handleMemoryChat first. Use the original Supabase and 1024-dimensional Voyage embedding space. Do not grant a service role to compensate for failed user authentication.

The default configuration has no production routes. Keep preview and production Workers separate. Production deployment requires an explicitly reviewed config with exactly two routes and workers_dev disabled. For controlled cutover attach routes before proxying the matching records. Check TLS, all sitemap links, static hashes, private API responses, sign-in, uploads and speech. Rollback by reverting affected records to DNS Only at their original targets after confirming Vercel is available. Original TTL 3600. Do not change other hosts. Merging to main can trigger the old Vercel workflow.

Production uses wrangler.production.jsonc and Worker uploadsoul-main. Run npm run build -- --sourcemap false in a clean checkout with only the Supabase public build values. During DNS changes retain the prior hashed assets until client caches expire. Stage the directory and verify before deploying with wrangler deploy -c wrangler.production.jsonc --keep-vars. Never replace the separate production secret bindings with preview credentials.

For an unavailable Azure speech resource both speech endpoints should return 503 and the default interactive reply should use the device speech engine. The animated avatar relay still needs a valid Azure resource. Never log the contents of its token response. Protected preview checks use synthetic data, not real accounts, recordings or photos.
