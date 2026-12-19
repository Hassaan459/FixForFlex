# Android survey tally

The Worker serves the four response counts at `/`. The popup submits one choice and a random vote ID to `POST /vote`. Retrying with the same ID returns the first response without counting it again.

1. Create the database with `npx wrangler d1 create fixforflex-survey`. Set `database_id` in `wrangler.toml` to the returned ID.
2. From this directory, run `npx wrangler d1 execute DB --remote --file=schema.sql` and then `npx wrangler deploy`.
3. Open the deployed URL to check the tally. Set `data-endpoint` on the survey section in `ui/popup.html` to that URL. The popup leaves the survey hidden while the endpoint is empty.
