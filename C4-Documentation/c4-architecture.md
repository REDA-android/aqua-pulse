# AQUA-PULSE — Architecture C4 (Context, Container, Component)

## 1. System Context Diagram (Level 1)

```mermaid
flowchart TB
    Farmer["Agriculteur / Citoyen / Juge (Smartphone PWA)"] -->|GPS, Clic Carte, GeoJSON local| System["AQUA-PULSE System"]
    System -->|Briefing terrain, Courbes, Script GEE| Farmer
    System -->|64D Satellite Embeddings| GEE["Google Earth Engine (AlphaEarth Foundations)"]
    System -->|Agroclimatologie 30j| NASA["NASA POWER Satellite API"]
    System -->|Prévisions ET0 & Pluie 7j| WN["DeepMind WeatherNext / Open-Meteo"]
    System -->|Synthèse IA Cloud| Gemma["Google DeepMind Gemma 3 Cloud API"]
    System -->|Géocodage| OSM["OpenStreetMap Nominatim"]
```

## 2. Container Diagram (Level 2)

```mermaid
flowchart LR
    subgraph CloudRun ["Google Cloud Run / Docker Container"]
        PWA["Mobile-First PWA (React 19 + TypeScript + Tailwind + Leaflet)"]
        API["Backend Scientifique (Python 3.12+ FastAPI + Uvicorn)"]
    end
    PWA -->|HTTPS JSON /api/analyze & /api/geocode| API
    API -->|earthengine-api| GEE["GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL"]
    API -->|HTTPS REST| NASA["power.larc.nasa.gov"]
    API -->|HTTPS REST| WN["api.open-meteo.com"]
    API -->|google-genai SDK| Gemma["gemma-3-27b-it"]
```

## 3. Component Diagram (Level 3 — Backend Python)

```mermaid
flowchart TD
    Main["main.py (FastAPI Router & PWA Static Host)"] --> NasaSvc["services/nasa_power.py"]
    Main --> WxSvc["services/weathernext.py"]
    Main --> GeeSvc["services/alphaearth_gee.py"]
    NasaSvc --> RiskSvc["services/hydric_risk.py"]
    WxSvc --> RiskSvc
    GeeSvc --> RiskSvc
    RiskSvc --> GemmaSvc["services/gemma_advisor.py"]
```
