# QA Control Room diagrams for LinkedIn

These four Mermaid diagrams explain the architecture without exposing sensitive information. Start with the business problem, then show the workflow, the agents, and how to present the results.

## 1. Executive overview

Specialized agents connect a Jira Story to automated QA evidence.

```mermaid
flowchart LR
    A[Jira Story] --> B[Refinement Bot]
    B --> C[QA Discovery Bot]
    C --> D[Test Author Bot]
    D --> E[Playwright]
    E --> F[QA evidence]
    F --> G[Story Done]

    classDef input fill:#172033,stroke:#7dd3fc,color:#f8fafc
    classDef agent fill:#312e81,stroke:#a5b4fc,color:#f8fafc
    classDef proof fill:#14532d,stroke:#86efac,color:#f8fafc
    class A input
    class B,C,D agent
    class E,F,G proof
```

## 2. Event handling and security

The webhook validates each request, filters duplicates, and serializes work per Story.

```mermaid
flowchart LR
    Jira[Jira] -->|Signed POST| Webhook[Next.js Webhook]
    Webhook --> HMAC{Valid HMAC?}
    HMAC -->|No| Reject[401 rejected]
    HMAC -->|Yes| ID{New event?}
    ID -->|No| Duplicate[202 duplicate ignored]
    ID -->|Yes| Queue[Per-issue queue]
    Queue --> Router[OpenCode orchestrator]
    Router --> Refiner[Refinement]
    Router --> Discovery[Discovery]
    Router --> Author[Author]
    Author --> Jira

    classDef security fill:#7f1d1d,stroke:#fca5a5,color:#fff
    classDef control fill:#1e3a8a,stroke:#93c5fd,color:#fff
    classDef agent fill:#312e81,stroke:#c4b5fd,color:#fff
    class HMAC,Reject,ID,Duplicate security
    class Webhook,Queue,Router control
    class Refiner,Discovery,Author agent
```

## 3. Agent responsibilities

Each agent has a specific responsibility and its own identity.

```mermaid
flowchart TB
    Story[SCRUM Story]

    Story --> R[Refinement Bot]
    R --> R1[Reads the issue and comments]
    R --> R2[Improves the description]
    R --> R3[Posts a refinement comment]

    Story --> Q[QA Discovery Bot]
    Q --> Q1[Reads acceptance criteria]
    Q --> Q2[Inspects e2e/]
    Q --> Q3[Reports coverage gaps]

    Story --> T[Test Author Bot]
    T --> T1[Reads the coverage report]
    T --> T2[Adds only missing tests]
    T --> T3[Runs Playwright]
    T --> T4[Reports results]

    classDef story fill:#0f172a,stroke:#38bdf8,color:#fff
    classDef agent fill:#312e81,stroke:#a5b4fc,color:#fff
    classDef action fill:#f8fafc,stroke:#64748b,color:#111827
    class Story story
    class R,Q,T agent
    class R1,R2,R3,Q1,Q2,Q3,T1,T2,T3,T4 action
```

## 4. Presenting the workflow with HyperFrames

HyperFrames turns the QA workflow into a repeatable visual explanation.

```mermaid
flowchart LR
    subgraph QA[QA workflow]
        Jira[Jira]
        Agents[QA agents]
        Tests[Playwright]
        Jira --> Agents --> Tests
    end

    subgraph HF[Presentation workflow]
        Brief[Technical brief]
        Router[HyperFrames Router]
        Core[Core Skills]
        Workflow[Specialized workflow]
        Render[Composition and rendering]
        Brief --> Router --> Core --> Workflow --> Render
    end

    Agents -.->|Anonymized inputs| Brief
    Tests -.->|Evidence summary| Brief

    classDef qa fill:#0f766e,stroke:#99f6e4,color:#fff
    classDef hf fill:#9a3412,stroke:#fdba74,color:#fff
    class Jira,Agents,Tests qa
    class Brief,Router,Core,Workflow,Render hf
```

## Suggested carousel

1. Open with “From a Jira Story to QA evidence.”
2. Show the business outcome.
3. Explain security and concurrency controls.
4. Explain how separate roles make each action traceable.
5. Demonstrate how HyperFrames illustrates the architecture.
6. Close with the value of trustworthy test evidence.

## Suggested post

We built a workflow in which a Jira Story triggers three specialized agents.

- Refinement Bot turns ambiguous context into testable criteria.
- QA Discovery Bot identifies gaps in coverage.
- Test Author Bot writes and runs the missing tests.

Each Story has a record of the checks performed, the results, and the bot responsible. HyperFrames turns the workflow into a visual explanation that we can reproduce independently of the QA run.

Clear responsibilities, verifiable events, and observable results make autonomous agents easier to trust.

## Publishing notes

- Export each diagram in a square or portrait format.
- Use blue for controls, purple for agents, green for evidence, and orange for HyperFrames.
- Omit ngrok URLs, tokens, bot emails, Jira IDs, and actual issue content.
- Render the Mermaid blocks as SVG or PNG and keep this file as the versioned source.
