# QA Control Room: diagramas para LinkedIn

Este documento contiene una secuencia de cuatro diagramas Mermaid para explicar la arquitectura sin mostrar detalles sensibles. La narrativa recomendada es: problema, flujo, agentes y extensibilidad.

## 1. Vision ejecutiva

Mensaje: una Story de Jira se transforma en evidencia de QA automatizada mediante agentes especializados.

```mermaid
flowchart LR
    A[Story en Jira] --> B[Refinement Bot]
    B --> C[QA Discovery Bot]
    C --> D[Test Author Bot]
    D --> E[Playwright]
    E --> F[Evidencia de QA]
    F --> G[Story Done]

    classDef input fill:#172033,stroke:#7dd3fc,color:#f8fafc
    classDef agent fill:#312e81,stroke:#a5b4fc,color:#f8fafc
    classDef proof fill:#14532d,stroke:#86efac,color:#f8fafc
    class A input
    class B,C,D agent
    class E,F,G proof
```

## 2. Flujo de eventos y seguridad

Mensaje: los agentes no se ejecutan de forma arbitraria; el webhook valida, deduplica y serializa cada Story.

```mermaid
flowchart LR
    Jira[Jira] -->|POST firmado| Webhook[Next.js Webhook]
    Webhook --> HMAC{HMAC valido?}
    HMAC -->|No| Reject[401 rechazado]
    HMAC -->|Si| ID{Evento nuevo?}
    ID -->|No| Duplicate[202 duplicado ignorado]
    ID -->|Si| Queue[Cola por issue]
    Queue --> Router[Orquestador OpenCode]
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

## 3. Responsabilidad por agente

Mensaje: cada agente tiene un contrato estrecho y una identidad operativa distinta.

```mermaid
flowchart TB
    Story[Story SCRUM]

    Story --> R[Refinement Bot]
    R --> R1[Lee issue y comentarios]
    R --> R2[Mejora descripcion]
    R --> R3[Agrega comentario de refinamiento]

    Story --> Q[QA Discovery Bot]
    Q --> Q1[Lee criterios de aceptacion]
    Q --> Q2[Inspecciona e2e/]
    Q --> Q3[Comenta cobertura faltante]

    Story --> T[Test Author Bot]
    T --> T1[Lee discovery]
    T --> T2[Crea solo tests faltantes]
    T --> T3[Ejecuta Playwright]
    T --> T4[Reporta resultados]

    classDef story fill:#0f172a,stroke:#38bdf8,color:#fff
    classDef agent fill:#312e81,stroke:#a5b4fc,color:#fff
    classDef action fill:#f8fafc,stroke:#64748b,color:#111827
    class Story story
    class R,Q,T agent
    class R1,R2,R3,Q1,Q2,Q3,T1,T2,T3,T4 action
```

## 4. HyperFrames como capa de comunicacion

Mensaje: HyperFrames no reemplaza a los agentes de QA; permite convertir el comportamiento del sistema en una explicacion visual reproducible.

```mermaid
flowchart LR
    subgraph QA[Plano operativo]
        Jira[Jira]
        Agents[Agentes QA]
        Tests[Playwright]
        Jira --> Agents --> Tests
    end

    subgraph HF[Plano de comunicacion]
        Brief[Brief tecnico]
        Router[HyperFrames Router]
        Core[Core Skills]
        Workflow[Workflow especializado]
        Render[Composicion y render]
        Brief --> Router --> Core --> Workflow --> Render
    end

    Agents -.->|insumos anonimizados| Brief
    Tests -.->|evidencia resumida| Brief

    classDef qa fill:#0f766e,stroke:#99f6e4,color:#fff
    classDef hf fill:#9a3412,stroke:#fdba74,color:#fff
    class Jira,Agents,Tests qa
    class Brief,Router,Core,Workflow,Render hf
```

## Orden sugerido para el carrusel

1. Portada: `De una Story de Jira a evidencia de QA`
2. Diagrama 1: el resultado visible para el negocio.
3. Diagrama 2: como se controla la seguridad y la concurrencia.
4. Diagrama 3: por que separar agentes por responsabilidad.
5. Diagrama 4: como HyperFrames puede convertir la arquitectura en una demo visual.
6. Cierre: automatizar no es solo ejecutar tests; es producir evidencia confiable.

## Copy sugerido

Construimos un flujo donde una Story de Jira activa una cadena de agentes especializados:

- Refinement Bot transforma contexto ambiguo en criterios accionables.
- QA Discovery Bot identifica cobertura faltante.
- Test Author Bot crea y ejecuta solo la automatizacion necesaria.

El resultado no es solamente un cambio de estado. Es evidencia de QA asociada a la misma Story, con controles de firma, deduplicacion, cola por issue e identidades separadas.

HyperFrames queda como una capa adicional: convierte este flujo tecnico en una explicacion visual reproducible, sin mezclar la responsabilidad de presentar con la responsabilidad de ejecutar QA.

La idea central: los agentes autonomos son mas confiables cuando tienen limites claros, eventos verificables y resultados observables.

## Notas de publicacion

- Exportar cada diagrama a formato cuadrado o vertical antes de publicarlo.
- Mantener una paleta consistente: azul para control, violeta para agentes, verde para evidencia y naranja para HyperFrames.
- No incluir URLs de ngrok, tokens, correos bot, IDs de Jira ni contenido real de issues.
- Para una version visual final, renderizar los bloques Mermaid a SVG o PNG y conservar este archivo como fuente versionada.
