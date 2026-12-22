import { SITE_URL as u } from "@/lib/site";

export const dynamic = "force-static";

export const GET = () =>
  new Response(
    `# DLS Builder

> A fan-made Dream League Soccer player database and squad builder. Not affiliated with First Touch Games.

Every page is server-rendered HTML and needs no sign-in to read. The player data is also available as JSON, with no key.

## Pages

- [Player database](${u}/players): every card, with filters in the URL. Example: ${u}/players?pos=CB&heightMin=190
- [Builder](${u}/squad-builder): build an XI. Add a player with ?add={playerId}, or open a club with ?club={slug}
- [Compare players](${u}/compare): up to four cards. Example: ${u}/compare?ids={id},{id}
- [Compare squads](${u}/compare/squads): two squads side by side, with ?a={squadId}&b={squadId}
- [Upgrade](${u}/upgrade): simulate spending 100 development points
- [Clubs](${u}/clubs), [Nations](${u}/nations), [Game versions](${u}/versions), [Seasons and events](${u}/seasons)
- [Community](${u}/community): squads people have published
- [Glossary](${u}/glossary): what each stat, position and card type means

## JSON API

- [OpenAPI description](${u}/openapi.json)
- [Search players](${u}/api/search?q=odegaard): quick lookup by name, club or nation. Accents are optional
- [Filter players](${u}/api/players?pos=CB&sort=spe): the same filters as the player database page
- One card with its version history: ${u}/api/players/{id}

Please keep to about 200 requests a minute. Above that the API answers 429 with a Retry-After header.
`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
