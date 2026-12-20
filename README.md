# Ask the data: a chat assistant for public regulatory filings

A personal prototype exploring one question: what if you could ask a regulatory data portal for what you need in plain English, instead of filling in a search form?

> **Unofficial demo.** This is not an FCA product, and it is not endorsed by or affiliated with the Financial Conduct Authority. The layout imitates [data.fca.org.uk](https://data.fca.org.uk) to show how an assistant could sit alongside it. Check any answer against the official portal before relying on it.

![The demo portal showing National Storage Mechanism search results for Barclays](docs/screenshot.jpg)

## The idea

Public filings are open to everyone, but finding the right one takes some know-how: which register to use, which fields to fill in, and which of thousands of results matters. Here a language model does that part. It chooses a search, runs it against live public data and explains what came back, with links to the source documents.

Questions it is designed to handle:

- "Show me recent Barclays filings"
- "Find documents mentioning climate risk"
- "What are the key risks in this annual report?"

## What it does

- **Tool calling:** the model picks between searches by company name, LEI or document text in the National Storage Mechanism (NSM), plus lookups in FIRDS (instruments) and FITRS (transparency data)
- **Finds topics:** searches the text of all filings for an exact phrase, such as "climate risk"
- **Reads documents:** pulls text from PDF and HTML filings to answer questions about their contents
- **Narrows broad questions:** searches first, then asks which filing type or year you meant
- **Stays on topic:** filters out unrelated questions and common prompt injection attempts
- **Streams answers,** showing what it is doing while it works

There are also conventional search pages for NSM, FIRDS and FITRS.

## Architecture

```mermaid
flowchart TB
    subgraph Browser
        widget["Chat widget"]
        pages["Search pages<br/>NSM, FIRDS, FITRS"]
    end

    subgraph Server["Next.js server"]
        chat["Chat API<br/>/api/chat"]
        checks["Rate limit and input filter"]
        loop["Tool-calling loop<br/>up to 5 turns"]
        rest["Search APIs<br/>/api/nsm, /api/firds, /api/fitrs"]
        tools["Data layer<br/>fca-tools.ts"]
        cache[("NSM results cache<br/>in memory")]
    end

    subgraph Models["Language models"]
        gemini["Gemini 3.8 Flash"]
        bedrock["AWS Bedrock<br/>optional"]
    end

    subgraph Data["FCA public data"]
        search["Search endpoints<br/>NSM, FIRDS, FITRS"]
        docs["Filings and data files"]
    end

    widget -->|question| chat
    chat -.->|streamed answer| widget
    chat --> checks --> loop
    loop <--> gemini
    loop <-.-> bedrock
    loop -->|tool calls| tools
    pages --> rest
    rest --> tools
    rest -->|FITRS files| docs
    tools <--> cache
    tools --> search
    tools --> docs
```

### How a question is answered

1. The chat widget sends the conversation to `/api/chat`.
2. The server applies a rate limit and screens out off-topic questions.
3. The model chooses a tool, such as a company search or a topic search.
4. The server runs it against the live data and hands the results back to the model.
5. The model either calls another tool, for example to read a filing, or writes the answer, which is streamed to the browser.

The model is Gemini 3.8 Flash by default (set `GEMINI_MODEL` to change it). AWS Bedrock can be used as the primary model instead, with Gemini as the fallback.

Built with Next.js 14 (App Router), TypeScript and Tailwind CSS.

## Run it locally

You need Node.js and a Gemini API key.

```bash
npm install
cp .env.example .env.local   # then add your key
npm run dev
```

Open http://localhost:3000.

## Limitations

- The data comes from the endpoints behind the public portal, not a documented developer API. They can change without notice and may refuse requests, particularly from cloud hosting.
- Topic searches match the exact phrase, so they can miss other wordings. Results are ordered by date, not relevance.
- The assistant reads an excerpt of up to 50,000 characters, so answers about long reports may be incomplete.
- Filtering a topic search to prospectuses currently returns nothing.
- Short selling data is not connected yet.
- Caching and rate limiting are held in memory, so they reset when the server restarts.
- This is a prototype, not production software.
