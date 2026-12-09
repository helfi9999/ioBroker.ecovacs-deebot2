# Development

```bash
npm ci
npm test
npm run pack:adapter
```

`npm test` compiles TypeScript and runs the Node.js test suite. `npm run test:package` validates package metadata and Admin configuration against ioBroker schemas. `npm run test:integration` installs the adapter with a real js-controller and checks startup without credentials. The GitHub workflow runs these checks on Linux with Node.js 22 and 24. Hardware and model-specific behavior still require practical testing.

See [publication preparation](doc/PUBLISHING.md) for the remaining release requirements.
