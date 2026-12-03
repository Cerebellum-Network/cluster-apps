# Cluster Apps

A collection Web Applications to manage a DDC Cluster

## Apps

- [Developer Console](apps/developer-console/README.md)
- [Node Provider Console](apps/node-provider)
- [Cluster Console](apps/cluster-console/README.md)
- [Global Registry](apps/global-registry)

## Releases

- [Release Notes](./CHANGELOG.md)

## Quick start

1. Install dependencies:

```bash
nvm exec npm i
```

2. Copy ENV file (`.env.dev` is Dragon 1 devnet, `.env.stage` testnet, `.env.prod` mainnet; the Developer
   Console's Sandboxes and Agents run on devnet, see [its README](apps/developer-console/README.md)):

```bash
cp .env.dev .env
```

3. Run an application:

```bash
nvm exec npm run start -w apps/developer-console
```

4. Build an application for production

```bash
nvm exec npm run build -w apps/developer-console
```
