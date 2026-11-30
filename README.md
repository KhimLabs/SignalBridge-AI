# SignalBridge AI

Turn rough notes into a clear message you can show or copy.

[Open the live app](https://signalbridge-ai-26c76.web.app/)

## Why it exists

At a library desk, transit counter, or campus office, a person may know what they need and still struggle to explain it in another language. SignalBridge helps them prepare a short communication card while keeping control over where their draft is processed.

## How to use it

1. Enter a short note and choose the card language and tone. For a demo, use a made-up situation such as “I missed the coach. Can I use this pass on the next one?”
2. Optionally choose **Normalize with AI** to clarify shorthand in the original language. Review the suggested wording before confirming it.
3. Choose **On-device** on a supported browser or **Cloud**. The Cloud action opens an editable preview. Review it and approve the send explicitly.
4. Review the card before showing or copying it. The badge identifies the accepted processing route. You can also show the original notes.

On-device capabilities depend on the browser, hardware, and model availability. Use compatible desktop Chrome with Gemini Nano to try local inference. On unsupported browsers, the app explains that local AI is unavailable. The Cloud route is optional and requires connectivity. Local inference can work offline after the app and required model are ready. A first visit still requires connectivity. The [language support notes](docs/LANGUAGE-SUPPORT.md) distinguish UI localization from model capability.

## Architecture and privacy

| Route | Implementation |
| --- | --- |
| On-device | Firebase AI Logic initializes Chrome’s local Gemini Nano model and requests `ONLY_ON_DEVICE`. An unavailable local route leaves the draft in place. |
| Cloud | Firebase AI Logic calls Gemini 3.5 Flash-Lite with `ONLY_IN_CLOUD`. Firebase App Check uses reCAPTCHA Enterprise for the hosted app. Each send requires approval of the preview. |
| Communication card | The app validates the result and attributes it to the accepted source. Original notes have a separate label. |

The TypeScript frontend is hosted on Firebase Hosting and uses Firebase’s browser SDK. The app keeps drafts in page memory and stores the interface language preference locally. It has no application database or analytics. Cloud previews mask common identifiers. Review them for remaining personal details and use synthetic or non-sensitive notes when testing. Review all AI output before relying on it.

## Run locally

Use Node.js 22.18+ or Node.js 24 LTS.

```sh
npm ci
npm run dev
```

Open the displayed localhost URL. You can use the composer and show the original notes without Firebase setup. For live inference in your own Firebase project:

1. Register a Firebase Web App and configure Firebase AI Logic with the Gemini Developer API.
2. Copy `.env.example` to `.env.local` and populate the Firebase Web App client configuration from the Firebase Console.
3. Follow the [web hybrid setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) for local inference. For a hosted production build, configure the [reCAPTCHA Enterprise App Check provider](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) and set its public website key. For localhost development, follow the [App Check debug guide](https://firebase.google.com/docs/app-check/web/debug-provider). Register debug tokens privately and keep them out of project files.
4. Use `npm run build` for production output. For regression checks, run `npm test` and `npm run test:normalization` after the build. The tests include simulated SDK responses.

## License

[Apache License 2.0](LICENSE). The Firebase JavaScript SDK and TypeScript retain their respective licenses.
