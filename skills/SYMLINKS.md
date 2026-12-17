# Skills from other projects

These skills are used in this setup but belong to their authors, so they are not copied here. Install the ones you want:

```bash
npx skills add <owner/repo> -s <skill> -g -a claude-code
```

`npx skills add <owner/repo> -l` lists what a repo offers. The names below were checked on GitHub on 2026-12-17; authors rename
things, so list first if one is not found.

| Skills | Repo | Licence | Good for |
|---|---|---|---|
| grill-me, codebase-design, diagnosing-bugs, teach, writing-for-agents, to-spec, to-tickets | [mattpocock/skills](https://github.com/mattpocock/skills) | MIT | Planning, module design, debugging, learning |
| expo-native-ui, expo-data-fetching, expo-dom, expo-ui, expo-module, expo-dev-client, expo-upgrade, eas-workflows, eas-app-stores, eas-hosting | [expo/skills](https://github.com/expo/skills) | MIT | Expo apps |
| react-native, composition-patterns | [gigs-slc/react-native-skills](https://github.com/gigs-slc/react-native-skills) | MIT | React Native speed and structure |
| android-development | [dpconde/claude-android-skill](https://github.com/dpconde/claude-android-skill) | MIT | Kotlin and Jetpack Compose |
| swiftui-pro | [twostraws/SwiftUI-Agent-Skill](https://github.com/twostraws/SwiftUI-Agent-Skill) | MIT | SwiftUI |
| swift-concurrency-pro | [twostraws/Swift-Concurrency-Agent-Skill](https://github.com/twostraws/Swift-Concurrency-Agent-Skill) | MIT | Swift concurrency |
| swift-testing-pro | [twostraws/Swift-Testing-Agent-Skill](https://github.com/twostraws/Swift-Testing-Agent-Skill) | MIT | Swift Testing |
| react-best-practices, deploy-to-vercel | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | none stated | React speed, Vercel deploys |
| the AWS set (aws-cdk, aws-serverless, aws-iam and more) | [aws/agent-toolkit-for-aws](https://github.com/aws/agent-toolkit-for-aws) | Apache-2.0 | AWS |
| obsidian-markdown, obsidian-bases, json-canvas, obsidian-cli | [obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills) | MIT | Writing Obsidian pages (used by `wiki-manage`) |

The docs in this repo use these names. Some have a new name upstream:

| Name here | Upstream now |
|---|---|
| grill-me | same name, mattpocock/skills |
| codebase-design | same name, mattpocock/skills |
| diagnosing-bugs | same name, mattpocock/skills |
| teach | same name, mattpocock/skills |
| writing-for-agents | same name, mattpocock/skills |
| write-a-prd | to-spec, mattpocock/skills |
| prd-to-plan | to-tickets, mattpocock/skills |
| upgrading-expo | expo-upgrade, expo/skills |
| use-dom | expo-dom, expo/skills |
| building-native-ui | expo-native-ui, expo/skills |
| native-data-fetching | expo-data-fetching, expo/skills |
| expo-ui-jetpack-compose | expo-ui, expo/skills |
| expo-ui-swiftui | expo-ui, expo/skills |
| expo-cicd-workflows | eas-workflows, expo/skills |
| expo-deployment | eas-app-stores and eas-hosting, expo/skills |
| expo-dev-client | same name, expo/skills |
| expo-module | same name, expo/skills |
| expo-api-routes | no longer a skill of its own: see the Expo Router docs |
| expo-tailwind-setup | no longer published |
| react-native | same name, gigs-slc/react-native-skills |
| vercel-composition-patterns | composition-patterns, vercel-labs/agent-skills |
| vercel-react-best-practices | react-best-practices, vercel-labs/agent-skills |
| deploy-to-vercel | same name, vercel-labs/agent-skills |
| next-cache-components | no longer published: use the Next.js docs on caching |
| android-development | same name, dpconde/claude-android-skill |
| swiftui-pro | same name, twostraws/SwiftUI-Agent-Skill |
| swift-concurrency-pro | same name, twostraws/Swift-Concurrency-Agent-Skill |
| swift-testing-pro | same name, twostraws/Swift-Testing-Agent-Skill |

## Linked Skills

The names these docs use. The `symlinks` check reads this list; a skill you have not installed is not an error.

android-development, building-native-ui, codebase-design, deploy-to-vercel,
diagnosing-bugs, expo-api-routes, expo-cicd-workflows, expo-deployment,
expo-dev-client, expo-module, expo-tailwind-setup, expo-ui-jetpack-compose,
expo-ui-swiftui, grill-me, native-data-fetching,
next-cache-components, prd-to-plan, react-native,
swift-concurrency-pro, swift-testing-pro, swiftui-pro, teach,
upgrading-expo, use-dom, vercel-composition-patterns,
vercel-react-best-practices, write-a-prd, writing-for-agents
