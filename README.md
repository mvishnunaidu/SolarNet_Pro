# SolarNet Pro — AI Solar Radiation & Rooftop PV Intelligence Platform

An end-to-end machine learning web platform for predicting solar irradiance (W/m²), plane-of-array (POA) tilted panel output, rooftop PV system sizing, financial ROI, and exportable engineering reports across India — built with **Python**, **Flask**, **Scikit-Learn**, **XGBoost**, **pvlib**, **Leaflet**, and **Chart.js**.

---

## Core Capabilities

- **Dual-Model ML Ensemble**: Combines `RandomForestRegressor` and `XGBoost` (50/50 average) trained with `pvlib` solar geometry features (`SolarZenith`, `SolarAzimuth`, `SolarElevation`, `SolarAirMassRel`, `ClearSkyGHI/DHI/DNI`, and cyclical time encodings).
- **Clean On-Demand Workflow**: Starts unpopulated so no placeholder coordinates or stale estimates are displayed until you search a location, enter coordinates, or drop a pin on the map.
- **India-Focused City, Town & PIN Autocomplete**: `/api/city-suggest` queries Open-Meteo and Nominatim geocoders filtered to India (`SUGGEST_COUNTRY_FILTER = "IN"`), supporting cities, small towns, villages, and 6-digit Indian PIN codes — plus empty-input inline validation.
- **Interactive Rooftop Solar Map (Tirupati Default)**: Centered on Tirupati (`13.6288°N, 79.4192°E`) with **Google Map**, **Satellite**, and **Dark** theme layers, browser GPS lookup, manual Lat/Lon coordinate entry, reverse geocoding (`/api/reverse-geocode`), and explicit **Predict & View Full Report** trigger.
- **5-Layer Weather Fallback Engine**: Progressive fault-tolerant weather sourcing:
  1. Live Open-Meteo Forecast API
  2. In-memory TTL forecast cache
  3. NASA POWER daily/hourly meteorological API
  4. Historical dataset hourly/monthly profiles (`Solar_Prediction.csv`)
  5. Clear-sky astronomical physics fallback
- **24-Hour GHI & Tilted POA Forecast**: Computes hourly GHI and Plane-of-Array tilted irradiance with astronomical horizon cutoff (`0 W/m²` at night), latitude-aware **Auto-Tilt**, and peak generation window detection.
- **Rooftop PV Sizing & Financial ROI Simulator**: Models panel count (`400W`–`550W`), Balance-of-System (BOS) losses, AC inverter clipping, LiFePO₄ battery storage (kWh), roof area/weight, INR (`₹`) & USD/EUR/GBP tariffs, payback period, LCOE, net export, and annual CO₂ savings.
- **Professional CSV & PDF Technical Exports**:
  - **Excel-Ready CSV Export**: UTF-8 BOM formatted report (`SolarNet_Pro_<Site>_<Date>.csv`) containing Site & System Summary, Instant ML Prediction, 24-hour irradiance/weather/PV/battery schedule, and Daily Totals row.
  - **Technical Report Preview & A4 PDF Print**: Dedicated report preview modal (`View & Save PDF Report`) formatted as an executive white-paper proposal with KPI cards, sizing & ROI tables, peak-hour highlights, and clean print isolation (`Print / Save PDF`).
- **All-Device Responsive UI**: Adaptive layout across desktop, tablet, and smartphone viewports (`320px+`) with slide-down mobile navigation drawer, compact auto-refresh controls, 4-column hero stat pill strip, and 2-column form inputs.

---

## Model Performance

Evaluated on held-out split from `Solar_Prediction.csv` (`14,054` daytime hourly records spanning `2021-01-01` to `2023-12-31`, `06:00–19:00`):

| Model | R² Score | RMSE (W/m²) | MAE (W/m²) |
| :--- | :---: | :---: | :---: |
| **Random Forest** | `0.9529` | `63.490` | `39.315` |
| **XGBoost** | `0.9648` | `54.891` | `34.309` |
| **Ensemble (50/50 RF + XGB)** | `0.9608` | `57.935` | — |

---

## Quick Start

### Option A — Automated Launchers
- **Windows**: Double-click `run.bat`
- **macOS / Linux**:
  ```bash
  chmod +x run.sh && ./run.sh
  ```

### Option B — Manual Setup
1. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```
2. **Train models** *(only needed if `models/random_forest.pkl` is not present locally)*:
   ```bash
   python train_model.py
   ```
3. **Start the server**:
   ```bash
   python app.py
   ```
4. **Open in browser**: `http://127.0.0.1:5000`

### Run Automated Tests
All backend routes, geocoding endpoints, horizon zero-irradiance checks, and null/DST safety guards are verified in `test_api.py` (`17` tests):
```bash
python test_api.py
```

---

## Upgrading from India-Only to Worldwide

Location autocomplete and map panning default to India (`IN`). To switch to worldwide coverage later:
1. In `app.py`, set `SUGGEST_COUNTRY_FILTER = None`.
2. In `static/js/app.js`, set `SUGGEST_COUNTRY_FILTER = null` and remove `maxBounds` from Leaflet map initialization if unrestricted global panning is desired.

---

## REST API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/` | Serves the SolarNet Pro web dashboard |
| `GET` | `/api/health` | Returns loaded model count, dataset readiness, and `pvlib` status |
| `GET` | `/api/metrics` | Returns RF/XGBoost/Ensemble evaluation metrics and top feature importances |
| `GET` | `/api/city-suggest?q=...` | Autocomplete for Indian cities, towns, areas, and PIN codes |
| `GET` | `/api/reverse-geocode?lat=...&lon=...` | Resolves coordinates into a human-readable place name |
| `GET` | `/api/weather?city=...` | Fetches live or fallback weather and solar inputs for a city or coordinates |
| `POST` | `/api/predict` | Runs RF, XGBoost, and Ensemble radiation prediction for supplied conditions |
| `POST` | `/api/hourly-prediction` | Generates 24-hour GHI and tilted POA forecast profile |
| `POST` | `/api/panel-estimate` | Computes PV system capacity, daily/monthly yield, roof footprint, and AC sizing |
| `POST` | `/api/system-simulation` | Simulates 24-hour PV vs. home load, battery dispatch, savings, ROI, and payback |

---

## Project Structure

```text
SolarNet_Pro/
├── app.py                   # Flask server, ML inference, 5-layer weather & geocoding API
├── train_model.py           # pvlib feature engineering & RF/XGBoost training pipeline
├── test_api.py              # 17 automated API, physics, and validation tests
├── Solar_Prediction.csv     # 14,054 daytime solar & meteorological records (2021–2023)
├── requirements.txt         # Runtime and training Python dependencies
├── Procfile / runtime.txt   # Gunicorn production deployment configuration
├── run.bat / run.sh         # One-click launch scripts (Windows / Unix)
├── models/                  # Serialized scalers, metadata, metrics, and trained models
├── templates/index.html     # Responsive dashboard & technical report modal template
└── static/
    ├── css/style.css        # Responsive glassmorphism styles, print CSS & theme rules
    ├── js/app.js            # App state, Chart.js graphs, Leaflet map, CSV/PDF exports
    └── images/solar-theme.jpg
```

---

## Tech Stack

- **Backend**: Python, Flask, Gunicorn, Requests
- **Machine Learning & Solar Physics**: Scikit-Learn, XGBoost, Pandas, NumPy, Joblib, pvlib
- **Frontend**: Vanilla JavaScript (ES6+), HTML5, CSS3, Chart.js 4.4, Leaflet 1.9.4
