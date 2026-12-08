# Air Quality Index (AQI) Monitoring and Analysis System

A modern, full-stack environmental monitoring web application built with **Python (Flask)**, **Vanilla JavaScript**, **Chart.js**, and **SQLite**, integrated with the **Open-Meteo Air Quality & Geocoding APIs**. 

The system tracks, evaluates, and visualizes air pollution levels using the official **Indian National AQI (CPCB piecewise linear interpolation formula)** side-by-side with the **US EPA AQI** and **European Air Quality Index (EAQI)**.

---

## 📌 Project Overview & Objectives
Air pollution is a major environmental threat affecting millions worldwide. This system addresses the need for accessible, real-time air quality metrics by:
- Monitoring criteria pollutants: **PM2.5, PM10, Nitrogen Dioxide (NO₂), Sulphur Dioxide (SO₂), Carbon Monoxide (CO), and Tropospheric Ozone (O₃)**.
- Computing the exact **Central Pollution Control Board (CPCB) National AQI** and pinpointing the **dominant pollutant**.
- Delivering health advisories for general populations, sensitive groups, outdoor exercise, and ventilation.
- Visualizing temporal pollution patterns over a 72-hour window while demarcating **historical observations** from **atmospheric model forecasts**.
- Maintaining an auditable **SQLite history log** of location queries.

---

## 🛠️ Technology Stack
| Layer | Technologies Used | Purpose |
| :--- | :--- | :--- |
| **Frontend** | HTML5, CSS3, Modern JavaScript (ES6+) | Responsive, clean environmental dashboard UI |
| **Visualization**| Chart.js (v4.4.1), Custom SVG Vector Gauges | Interactive multi-pollutant line charts, trend horizons, standards comparison |
| **Backend** | Python 3.10+, Flask 3.x, Requests | RESTful API endpoints, coordinates translation, CPCB algorithm execution |
| **Database** | SQLite3 (`air_quality.db`) | Local persistent storage of query snapshots & timestamps |
| **External APIs** | Open-Meteo Air Quality & Geocoding APIs | Free, open-access, zero-key global atmospheric data (CAMS / ECMWF models) |

---

## 📁 Project Directory Structure
```text
air-quality-index/
├── .env.example             # Template for configuration settings
├── requirements.txt         # Python library dependencies
├── README.md                # Comprehensive project documentation
├── database.py              # SQLite connection, table initialization & history query handler
├── aqi_calculator.py        # CPCB piecewise linear interpolation formula & health advisories
├── app.py                   # Main Flask application & RESTful routing
├── static/
│   ├── css/
│   │   └── style.css        # Responsive styling with environmental color-coded severity bands
│   └── js/
│       └── app.js           # Frontend state management, Chart.js instances, SVG gauge, autocomplete
└── templates/
    └── index.html           # Single-page dashboard containing Dashboard, Analysis, History, About, Help
```

---

## 🚀 Quick Start Guide (Windows & VS Code)

### Prerequisites
1. **Python 3.10 or later** installed on your system ([python.org](https://www.python.org/downloads/)).
2. **Visual Studio Code (VS Code)** installed.
3. Make sure to check the box **"Add Python to PATH"** during Python installation.

---

### Step 1: Open Project in VS Code
1. Open VS Code.
2. Go to **File -> Open Folder...** and select the `air-quality-index` folder.
3. Open the integrated terminal (`Ctrl + ~` or **Terminal -> New Terminal**).

---

### Step 2: (Recommended) Create & Activate a Virtual Environment
In the VS Code terminal (PowerShell or Command Prompt):
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```
*(If running Command Prompt `cmd.exe`: run `venv\Scripts\activate.bat`)*

---

### Step 3: Install Required Dependencies
Install Flask, Requests, and python-dotenv using pip:
```powershell
pip install -r requirements.txt
```

---

### Step 4: Run the Flask Application
Start the backend server:
```powershell
python app.py
```

You should see output similar to:
```text
=======================================================
  Air Quality Index (AQI) Monitoring & Analysis System 
  Running on: http://127.0.0.1:5000
  Default Location: New Delhi, India
=======================================================
 * Serving Flask app 'app'
 * Debug mode: on
```

---

### Step 5: Access the Web Application
Open your web browser and navigate to:
```
http://127.0.0.1:5000
```
The application will automatically load live air quality metrics for **New Delhi, India** as the default demonstration city!

---

## 🧮 How the AQI is Calculated

### Indian National Air Quality Index (CPCB Standard)
The Central Pollution Control Board (CPCB) calculates the National AQI using **piecewise linear interpolation** across six criteria pollutants:

$$I_p = \left[ \frac{I_{hi} - I_{lo}}{B_{hi} - B_{lo}} \right] \times (C_p - B_{lo}) + I_{lo}$$

Where:
- $C_p$: Measured concentration of pollutant $p$
- $B_{hi}$: Concentration breakpoint greater than or equal to $C_p$
- $B_{lo}$: Concentration breakpoint less than or equal to $C_p$
- $I_{hi}$: Index breakpoint corresponding to $B_{hi}$
- $I_{lo}$: Index breakpoint corresponding to $B_{lo}$
- $I_p$: Computed Sub-Index for pollutant $p$

#### Overall AQI and Dominant Pollutant:
$$\text{Overall AQI} = \max\left(I_{PM2.5}, I_{PM10}, I_{NO_2}, I_{SO_2}, I_{CO}, I_{O_3}\right)$$

The pollutant yielding the highest sub-index is designated as the **dominant pollutant**, responsible for determining the overall air quality category.

### CPCB Breakpoint Reference Table
| Category | AQI Range | PM2.5 (24h) $\mu g/m^3$ | PM10 (24h) $\mu g/m^3$ | NO₂ (24h) $\mu g/m^3$ | SO₂ (24h) $\mu g/m^3$ | CO (8h) $mg/m^3$ | O₃ (8h) $\mu g/m^3$ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Good** | 0 – 50 | 0 – 30 | 0 – 50 | 0 – 40 | 0 – 40 | 0 – 1.0 | 0 – 50 |
| **Satisfactory** | 51 – 100 | 30 – 60 | 50 – 100 | 40 – 80 | 40 – 80 | 1.0 – 2.0 | 50 – 100 |
| **Moderate** | 101 – 200 | 60 – 90 | 100 – 250 | 80 – 180 | 80 – 380 | 2.0 – 10.0 | 100 – 168 |
| **Poor** | 201 – 300 | 90 – 120 | 250 – 350 | 180 – 280 | 380 – 800 | 10.0 – 17.0 | 168 – 208 |
| **Very Poor** | 301 – 400 | 120 – 250 | 350 – 430 | 280 – 400 | 800 – 1600 | 17.0 – 34.0 | 208 – 748 |
| **Severe** | 401 – 500 | 250 – 380+ | 430 – 510+ | 400 – 500+ | 1600 – 2000+ | 34.0 – 50.0+ | 748 – 1000+ |

### Comparing CPCB vs US EPA AQI
- **Indian CPCB NAQI:** Tailored to South Asian tropical climatic and geographical conditions with higher permissible baseline particulate levels ($60\ \mu g/m^3$ for PM2.5).
- **US EPA AQI:** Implements US Clean Air Act standards ($12\ \mu g/m^3$ breakpoint for PM2.5).
Our platform prevents misinformation by explicitly tagging every scale and providing simultaneous side-by-side comparison.

---

## 🔄 End-to-End System Workflow (For Presentation & Viva)
```mermaid
flowchart TD
    A["User Input: City or Lat/Lon"] --> B["Flask Backend: /api/air-quality"]
    B --> C["Open-Meteo Geocoding API"]
    C -->|Coordinates| D["Open-Meteo Air Quality API"]
    D -->|Atmospheric Concentrations: PM2.5, PM10, CO, NO2, SO2, O3| E["aqi_calculator.py"]
    E -->|Linear Interpolation Formula| F["Compute Sub-Indices & Dominant Pollutant"]
    F --> G["Extract Official US EPA & European AQI"]
    G --> H["Save Snapshot to SQLite: database.py"]
    H --> I["JSON Response to Frontend"]
    I --> J["SVG Gauge & Category Badges"]
    I --> K["Chart.js: Past Observations vs Forecast"]
    I --> L["Health Advisory Cards & Safe Standard Limits"]
```

1. **User Action:** The user enters a city name (assisted by real-time autocomplete) or specifies decimal coordinates.
2. **Geocoding & Atmospheric Query:** Flask calls Open-Meteo services to retrieve current and 72-hour hourly concentrations.
3. **Sub-Index Evaluation:** `aqi_calculator.py` executes piecewise linear interpolation for each criteria pollutant, identifies the maximum sub-index as the overall AQI, and determines the dominant pollutant.
4. **Data Persistence:** `database.py` stores an auditable record in SQLite with timestamps and coordinates.
5. **Dynamic Rendering:** The frontend updates the SVG gauge arc, colors the severity badges, renders the health precautions, and initializes interactive Chart.js line and bar graphs.

---

## 🧪 Sample Test Cases & Error Handling

| Test Case | Input | Expected Output | Status |
| :--- | :--- | :--- | :--- |
| **Valid Default City** | "New Delhi" | 200 status code, CPCB AQI, dominant pollutant PM2.5, full hourly chart. | PASS |
| **Valid Custom City** | "Mumbai" or "London" | Correct coordinates fetched via geocoding, scales populated. | PASS |
| **Manual Coordinates** | Lat: `28.6139`, Lon: `77.2090` | Direct coordinate fetch without geocoding latency. | PASS |
| **Invalid City Name** | "NonExistentCityXYZ999" | Clear 404 message: `"Could not find location matching..."`. | PASS |
| **Out-of-range Coordinates** | Lat: `150.0`, Lon: `200.0` | 400 Bad Request: `"Latitude must be [-90, 90]..."`. | PASS |
| **Database History Query** | Navigate to `/api/history` | Returns list of recent queries from SQLite database. | PASS |

---

## 🔮 Future Enhancements & Hardware IoT Integration
1. **IoT Hardware Integration (ESP32 / Arduino):**
   - Connect physical sensors: **PMS5003 / SDS011** (Laser PM2.5/PM10 sensor) and **MQ-135** (Air quality gas sensor).
   - Transmit real indoor and outdoor data to Flask via HTTP POST or MQTT protocol.
2. **Machine Learning Predictive Modeling:**
   - Implement an LSTM or Random Forest regressor to predict AQI spikes 24 hours in advance using temperature, humidity, wind speed, and historical patterns.
3. **Push Notifications & Smog Alerts:**
   - WebPush / SMS notification alerts when local AQI exceeds the "Poor" (>200) or "Severe" (>400) thresholds.
4. **Spatial Heatmap Mapping:**
   - Leaflet.js / OpenStreetMap overlay showing geographic color-coded pollution clusters across districts and states.
