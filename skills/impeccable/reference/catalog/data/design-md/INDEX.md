# DESIGN.md corpus — index

Real design systems extracted from public sites, one file per site. Each file carries a full token
set: named colors with roles, a complete type hierarchy (size/weight/leading/tracking), component
states, spacing scale, elevation, and do/don't guardrails.

**Read a file only after picking it from this index** — they average ~30 KB, so loading several
blind is pure context burn. Grep the index, open one, take what you need.

```bash
# find candidates by feel, then open exactly one
rg -i "editorial|dark|monochrome" ~/.claude/skills/ui-ux-catalog/data/design-md/INDEX.md
sed -n "1,60p"  ~/.claude/skills/ui-ux-catalog/data/design-md/linear.app.md   # frontmatter = colors + type
```

> **Layer-2 precedence applies, and it is not optional.** These are *reference vocabulary*, never
> clone targets — every one is a live trademarked identity. impeccable's font ban-filter and absolute
> bans still win, and palette hexes are adapted into OKLCH per `reference/color-and-contrast.md`,
> never pasted raw. Use them to answer "what does a *serious* fintech type scale look like", not to
> reproduce Stripe.

## AI & LLM Platforms

| Site | File | Character |
|---|---|---|
| Claude | `claude.md` | Anthropic's AI assistant. Warm terracotta accent, clean editorial layout |
| Cohere | `cohere.md` | Enterprise AI platform. Vibrant gradients, data-rich dashboard aesthetic |
| ElevenLabs | `elevenlabs.md` | AI voice platform. Dark cinematic UI, audio-waveform aesthetics |
| Jobright | `jobright.md` | AI job-hunting platform. Spring-mint green, black pill buttons, condensed Titillium headlines |
| Minimax | `minimax.md` | AI model provider. Bold dark interface with neon accents |
| Mistral AI | `mistral.ai.md` | Open-weight LLM provider. French-engineered minimalism, purple-toned |
| Ollama | `ollama.md` | Run LLMs locally. Terminal-first, monochrome simplicity |
| OpenCode AI | `opencode.ai.md` | AI coding platform. Developer-centric dark theme |
| Replicate | `replicate.md` | Run ML models via API. Clean white canvas, code-forward |
| Runway | `runwayml.md` | AI creative-tools platform with an editorial film-festival aesthetic — cinematic dark heroes, paper-white reading bands, single proprietary sans, and pure black pill CTAs. |
| Together AI | `together.ai.md` | Open-source AI infrastructure. Technical, blueprint-style design |
| VoltAgent | `voltagent.md` | AI agent framework. Void-black canvas, emerald accent, terminal-native |
| xAI | `x.ai.md` | Elon Musk's AI lab. Stark monochrome, futuristic minimalism |

## Developer Tools & IDEs

| Site | File | Character |
|---|---|---|
| Cursor | `cursor.md` | AI-first code editor. Sleek dark interface, gradient accents |
| Expo | `expo.md` | React Native platform. Dark theme, tight letter-spacing, code-centric |
| Lovable | `lovable.md` | AI full-stack builder. Playful gradients, friendly dev aesthetic |
| Raycast | `raycast.md` | Productivity launcher. Sleek dark chrome, vibrant gradient accents |
| Superhuman | `superhuman.md` | Fast email client. Premium dark UI, keyboard-first, purple glow |
| Vercel | `vercel.md` | Frontend deployment platform. Black and white precision, Geist font |
| Warp | `warp.md` | Modern terminal. Dark IDE-like interface, block-based command UI |

## Backend, Database & DevOps

| Site | File | Character |
|---|---|---|
| ClickHouse | `clickhouse.md` | Fast analytics database. Yellow-accented, technical documentation style |
| Composio | `composio.md` | Tool integration platform. Modern dark with colorful integration icons |
| HashiCorp | `hashicorp.md` | Infrastructure automation. Enterprise-clean, black and white |
| MongoDB | `mongodb.md` | Document database. Green leaf branding, developer documentation focus |
| Oracle | `oracle.md` | Enterprise cloud and database software. Warm neutral ladder, charcoal-only actions, red saved for the wordmark |
| PostHog | `posthog.md` | Product analytics. Playful hedgehog branding, developer-friendly dark UI |
| Sanity | `sanity.md` | Headless content platform with a dark-first editorial marketing surface — 112px display type, IBM Plex Mono technical eyebrows, and a single coral-red accent reserved for the highest-priority CTA. |
| Sentry | `sentry.md` | Error monitoring. Dark dashboard, data-dense, pink-purple accent |
| Supabase | `supabase.md` | Open-source Firebase alternative. Dark emerald theme, code-first |

## Productivity & SaaS

| Site | File | Character |
|---|---|---|
| Cal.com | `cal.md` | Open-source scheduling. Clean neutral UI, developer-oriented simplicity |
| Intercom | `intercom.md` | Customer messaging. Friendly blue palette, conversational UI patterns |
| Linear | `linear.app.md` | Project management for engineers. Ultra-minimal, precise, purple accent |
| Mintlify | `mintlify.md` | Documentation platform. Clean, green-accented, reading-optimized |
| Notion | `notion.md` | All-in-one workspace. Warm minimalism, serif headings, soft surfaces |
| Resend | `resend.md` | Email API for developers. Minimal dark theme, monospace accents |
| SAP | `sap.md` | Enterprise business software. White canvas, flat blue bands, application-frame chrome |
| Zapier | `zapier.md` | Automation platform. Warm orange, friendly illustration-driven |
| Slack | `slack.md` | Workplace messaging. Deep aubergine primary, cream-lavender hero gradients, pill CTAs. Upstream labels this an "inspired interpretation", not a direct extraction |

## Design & Creative Tools

| Site | File | Character |
|---|---|---|
| Airtable | `airtable.md` | Spreadsheet-database hybrid. Colorful, friendly, structured data aesthetic |
| Clay | `clay.md` | Creative agency. Organic shapes, soft gradients, art-directed layout |
| Figma | `figma.md` | Collaborative design tool. Vibrant multi-color, playful yet professional |
| Framer | `framer.md` | Website builder. Bold black and blue, motion-first, design-forward |
| Miro | `miro.md` | Visual collaboration. Bright yellow accent, infinite canvas aesthetic |
| Webflow | `webflow.md` | Visual web builder. Blue-accented, polished marketing site aesthetic |

## Fintech & Crypto

| Site | File | Character |
|---|---|---|
| Binance | `binance.md` | Crypto exchange. Bold Binance Yellow on monochrome, trading-floor urgency |
| Coinbase | `coinbase.md` | Crypto exchange. Clean blue identity, trust-focused, institutional feel |
| Kraken | `kraken.md` | Crypto trading platform. Purple-accented dark UI, data-dense dashboards |
| Mastercard | `mastercard.md` | Global payments network. Warm cream canvas, orbital pill shapes, editorial warmth |
| Mercury | `mercury.md` | Startup banking platform. Ink-violet night world, indigo action pill, light custom sans |
| NerdWallet | `nerdwallet.md` | Personal finance comparison platform. Deep spruce green, mint washes, near-square corners |
| Revolut | `revolut.md` | Digital banking. Sleek dark interface, gradient cards, fintech precision |
| Stripe | `stripe.md` | Payment infrastructure. Signature purple gradients, weight-300 elegance |
| Wise | `wise.md` | International money transfer. Bright green accent, friendly and clear |

## E-commerce & Retail

| Site | File | Character |
|---|---|---|
| Airbnb | `airbnb.md` | Travel marketplace. Warm coral accent, photography-driven, rounded UI |
| Meta | `meta.md` | Tech retail store. Photography-first, binary light/dark surfaces, Meta Blue CTAs |
| mydealz | `mydealz.md` | German deals community. Dense white-card feed, hot and cold voting pill, brand green |
| Nike | `nike.md` | Athletic retail. Monochrome UI, massive uppercase Futura, full-bleed photography |
| Shopify | `shopify.md` | E-commerce platform. Dark-first cinematic, neon green accent, ultra-light display type |
| Starbucks | `starbucks.md` | Coffee retail flagship. Four-tier earth-green system, warm cream canvas, proprietary SoDoSans typography |

## Media & Consumer Tech

| Site | File | Character |
|---|---|---|
| Al Jazeera | `aljazeera.md` | Global news network. Flat white paper, dense Roboto headlines, orange signature and live red |
| Apple | `apple.md` | Consumer electronics. Premium white space, SF Pro, cinematic imagery |
| DJI | `dji.md` | Drone and camera maker. Studio product tiles, engineering-blue pills, tight Open Sans |
| HP | `hp.md` | PC and printer maker. Pure white canvas, HP Electric Blue signal CTA, geometric Forma DJR Micro, blue chevron decorations |
| IBM | `ibm.md` | Enterprise technology. Carbon design system, structured blue palette |
| NVIDIA | `nvidia.md` | GPU computing. Green-black energy, technical power aesthetic |
| Oura | `oura.md` | Smart ring wellness brand. Warm paper cream, editorial serif, earth-tone accents |
| Pinterest | `pinterest.md` | Visual discovery platform. Red accent, masonry grid, image-first |
| PlayStation | `playstation.md` | Gaming console retail. Three-surface channel layout, cyan hover-scale interaction |
| SpaceX | `spacex.md` | Space technology. Stark black and white, full-bleed imagery, futuristic |
| Spotify | `spotify.md` | Music streaming. Vibrant green on dark, bold type, album-art-driven |
| The Verge | `theverge.md` | Tech editorial media. Acid-mint and ultraviolet accents, Manuka display type |
| Uber | `uber.md` | Mobility platform. Bold black and white, tight type, urban energy |
| Vodafone | `vodafone.md` | Global telecom brand. Monumental uppercase display, Vodafone Red chapter bands |
| WIRED | `wired.md` | Tech magazine. Paper-white broadsheet density, custom serif, ink-blue links |

## Automotive

| Site | File | Character |
|---|---|---|
| BMW | `bmw.md` | Luxury automotive. Dark premium surfaces, precise German engineering aesthetic |
| BMW M | `bmw-m.md` | Performance automotive. Motorsport-inspired contrast, M color accents, precision-driven layout |
| Bugatti | `bugatti.md` | Luxury hypercar. Cinema-black canvas, monochrome austerity, monumental display type |
| Ferrari | `ferrari.md` | Luxury automotive. Chiaroscuro black-white editorial, Ferrari Red with extreme sparseness |
| Lamborghini | `lamborghini.md` | Luxury automotive. True black cathedral, gold accent, LamboType custom Neo-Grotesk |
| Renault | `renault.md` | French automotive. Vivid aurora gradients, NouvelR proprietary typeface, zero-radius buttons |
| Tesla | `tesla.md` | Electric vehicles. Radical subtraction, cinematic full-viewport photography, Universal Sans |

## Retro Web · DESIGN.md Nostalgia

| Site | File | Character |
|---|---|---|
| Dell (1996) | `dell-1996.md` | Catalog-era enterprise web. Literal black page frame, flat color-block "ribbon cards", chunky Helvetica-Black titles over Times Roman body, and hand-cut GIF stickers (NEW! bursts, award seals, beveled product photos). |
| Nintendo.com (2001) | `nintendo-2001.md` | Y2K "console chrome" web. Brushed-periwinkle beveled metal panels, a halftone-dotted carbon nav glowing amber, outlined Arial-Black box-art wordmarks over circuit-board hero fields, and a pixel Mario welcome bubble. |
