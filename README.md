# SolarNet Pro — AI Solar Radiation & Rooftop PV Intelligence Platform

An end-to-end machine learning web application for predicting solar irradiance (W/m²), plane-of-array (POA) tilted panel output, and real-world rooftop solar PV sizing across India — with instant city/town/PIN autocomplete, interactive Google Maps & Dark map layers, and a 5-layer weather fallback engine.

Built with **Python**, **Flask**, **Scikit-Learn (Random Forest)**, **XGBoost**, **pvlib**, **Leaflet**, and **Chart.js**.

---

## Core Capabilities

- **Dual-Model ML Ensemble**: Combines a `RandomForestRegressor` and an `XGBoost` regressor (50/50 average) trained with `pvlib` solar geometry features (`SolarZenith`, `SolarAzimuth`, `SolarElevation`, `SolarAirMassRel`, `ClearSkyGHI/DHI/DNI`, and cyclical time encodings).
- **Clean On-Demand Workflow**: Starts with clean, unpopulated prediction fields so no placeholder values are shown until you choose a city, search an area/PIN, enter coordinates, or click the map.
- **India-Focused City, Town & PIN Autocomplete**: `/api/city-suggest` queries Open-Meteo and Nominatim geocoders filtered to India (`SUGGEST_COUNTRY_FILTER = "IN"`), supporting Tier-1 cities, small towns, villages, and 6-digit Indian PIN codes — plus empty-input inline validation.
- **Interactive Rooftop Solar Map (Tirupati Default)**: Centered on Tirupati (`13.6288°N, 79.4192°E`) with **Google Map**, **Satellite**, and **Dark** theme switchers, browser GPS lookup, manual Lat/Lon input, reverse geocoding (`/api/reverse-geocode`), and explicit **Predict & View Full Report** execution.
- **5-Layer Weather Fallback Engine**: Guarantees uptime via progressive fallback:
  1. Live Open-Meteo Forecast API
  2. In-memory TTL forecast cache
  3. NASA POWER daily/hourly meteorological API
  4. Historical monthly/hourly dataset profiles (`Solar_Prediction.csv`)
  5. Clear-sky astronomical physics fallback
- **24-Hour GHI & Tilted POA Profile**: Computes hourly GHI and Plane-of-Array tilted irradiance with astronomical horizon cutoff (`0 W/m²` at night), latitude-aware **Auto-Tilt**, and optimal peak generation window detection.
- **Rooftop PV Sizing & Financial ROI Calculator**: Models panel count (`400W`–`550W`), Balance-of-System (BOS) losses, inverter AC clipping, battery storage (kWh), roof area/weight, INR (₹) & USD ($) tariffs, payback period, LCOE, and CO₂ offset.
- **Fully Responsive UI**: Adapted for mobile phones (`320px+`), tablets, and wide desktop screens with touch-friendly controls, CSV export, and printable summary styling.

---

## Model Performance

Evaluated on held-out test split from `Solar_Prediction.csv` (`14,054` daytime hourly records spanning `2021-01-01` to `2023-12-31`, `06:00–19:00`):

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
2. **Train models** *(required only if `models/random_forest.pkl` is not present locally)*:
   ```bash
   python train_model.py
   ```
3. **Run the server**:
   ```bash
   python app.py
   ```
4. **Open in browser**: `http://127.0.0.1:5000`

### Run Test Suite
All backend routes, geocoding endpoints, physics horizon cutoffs, and null/edge-case guards are verified in `test_api.py` (`17` tests):
```bash
python test_api.py
```

---

## Upgrading from India-Only to Worldwide

Both backend suggestions and frontend map search default to India (`IN`). To unlock worldwide suggestions and global map bounds later:
1. In `app.py`, change `SUGGEST_COUNTRY_FILTER = "IN"` to `SUGGEST_COUNTRY_FILTER = None`.
2. In `static/js/app.js`, change `SUGGEST_COUNTRY_FILTER = 'IN'` to `SUGGEST_COUNTRY_FILTER = null`, and remove `maxBounds` from Leaflet initialization if unrestricted panning is desired.

---

## REST API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/` | Serves the SolarNet Pro web dashboard |
| `GET` | `/api/health` | Returns loaded model count, dataset readiness, and `pvlib` status |
| `GET` | `/api/metrics` | Returns RF/XGBoost/Ensemble evaluation metrics and top feature importances |
| `GET` | `/api/city-suggest?q=...` | Autocomplete for Indian cities, towns, areas, and PIN codes |
| `GET` | `/api/reverse-geocode?lat=...&lon=...` | Resolves coordinates into a human-readable place name |
| `GET` | `/api/weather?city=...` | Fetches live or fallback weather and solar inputs for a city or coordinate pair |
| `POST` | `/api/predict` | Runs RF, XGBoost, and Ensemble radiation prediction for supplied conditions |
| `POST` | `/api/hourly-prediction` | Generates 24-hour GHI and tilted POA forecast profile |
| `POST` | `/api/panel-estimate` | Computes PV system capacity, daily/monthly yield, roof footprint, and AC sizing |
| `POST` | `/api/system-simulation` | Simulates 24-hour PV vs. home load, battery dispatch, savings, ROI, and payback |

---

## Project Structure

```text
SolarNet_Pro/
├── app.py                   # Flask server, ML inference, 5-layer weather & geocoding API
├── train_model.py           # Feature engineering (pvlib) & RF/XGBoost training pipeline
├── test_api.py              # 17 automated API, physics, and validation tests
├── Solar_Prediction.csv     # 14,054 daytime solar & meteorological records (2021–2023)
├── requirements.txt         # Runtime and training Python dependencies
├── Procfile / runtime.txt   # Gunicorn deployment configuration
├── run.bat / run.sh         # One-click startup scripts (Windows / Unix)
├── models/                  # Serialized scalers, metadata, metrics, and trained models
├── templates/index.html     # Responsive dashboard HTML template
└── static/
    ├── css/style.css        # Dark glassmorphism styles & responsive media queries
    ├── js/app.js            # Frontend state, Chart.js graphs, Leaflet map & PV sizing UI
    └── images/solar-theme.jpg
```

---

## Tech Stack

- **Backend**: Python, Flask, Gunicorn, Requests
- **Machine Learning & Solar Physics**: Scikit-Learn, XGBoost, Pandas, NumPy, Joblib, pvlib
- **Frontend**: Vanilla JavaScript (ES6+), HTML5, CSS3, Chart.js 4.4, Leaflet 1.9.4
