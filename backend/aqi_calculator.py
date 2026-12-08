"""
aqi_calculator.py - Air Quality Index Calculator and Health Evaluator
Implements official Indian Central Pollution Control Board (CPCB) NAQI formula
and provides standard mapping for US EPA AQI and European AQI (EAQI).
"""

# Indian National AQI (CPCB) Breakpoint Table: (B_lo, B_hi, I_lo, I_hi)
CPCB_BREAKPOINTS = {
    'pm2_5': [
        (0.0, 30.0, 0, 50),
        (30.0, 60.0, 51, 100),
        (60.0, 90.0, 101, 200),
        (90.0, 120.0, 201, 300),
        (120.0, 250.0, 301, 400),
        (250.0, 380.0, 401, 500)
    ],
    'pm10': [
        (0.0, 50.0, 0, 50),
        (50.0, 100.0, 51, 100),
        (100.0, 250.0, 101, 200),
        (250.0, 350.0, 201, 300),
        (350.0, 430.0, 301, 400),
        (430.0, 510.0, 401, 500)
    ],
    'nitrogen_dioxide': [
        (0.0, 40.0, 0, 50),
        (40.0, 80.0, 51, 100),
        (80.0, 180.0, 101, 200),
        (180.0, 280.0, 201, 300),
        (280.0, 400.0, 301, 400),
        (400.0, 500.0, 401, 500)
    ],
    'sulphur_dioxide': [
        (0.0, 40.0, 0, 50),
        (40.0, 80.0, 51, 100),
        (80.0, 380.0, 101, 200),
        (380.0, 800.0, 201, 300),
        (800.0, 1600.0, 301, 400),
        (1600.0, 2000.0, 401, 500)
    ],
    'carbon_monoxide': [ # Breakpoints in mg/m³
        (0.0, 1.0, 0, 50),
        (1.0, 2.0, 51, 100),
        (2.0, 10.0, 101, 200),
        (10.0, 17.0, 201, 300),
        (17.0, 34.0, 301, 400),
        (34.0, 50.0, 401, 500)
    ],
    'ozone': [
        (0.0, 50.0, 0, 50),
        (50.0, 100.0, 51, 100),
        (100.0, 168.0, 101, 200),
        (168.0, 208.0, 201, 300),
        (208.0, 748.0, 301, 400),
        (748.0, 1000.0, 401, 500)
    ]
}

POLLUTANT_METADATA = {
    'pm2_5': {
        'name': 'Fine Particulate Matter (PM2.5)',
        'short': 'PM2.5',
        'unit': 'µg/m³',
        'source': 'Vehicle exhaust, industrial emissions, construction dust, burning biomass',
        'cpcb_standard_24h': 60.0
    },
    'pm10': {
        'name': 'Inhalable Particulate Matter (PM10)',
        'short': 'PM10',
        'unit': 'µg/m³',
        'source': 'Road dust, construction sites, agriculture, windblown soil',
        'cpcb_standard_24h': 100.0
    },
    'carbon_monoxide': {
        'name': 'Carbon Monoxide (CO)',
        'short': 'CO',
        'unit': 'mg/m³',
        'source': 'Incomplete combustion in motor vehicles, gas stoves, biomass burning',
        'cpcb_standard_24h': 2.0 # 8-hr standard in mg/m³
    },
    'nitrogen_dioxide': {
        'name': 'Nitrogen Dioxide (NO₂)',
        'short': 'NO₂',
        'unit': 'µg/m³',
        'source': 'Internal combustion engines, power plants, thermal boilers',
        'cpcb_standard_24h': 80.0
    },
    'sulphur_dioxide': {
        'name': 'Sulphur Dioxide (SO₂)',
        'short': 'SO₂',
        'unit': 'µg/m³',
        'source': 'Coal/oil combustion in thermal power plants and metal smelting',
        'cpcb_standard_24h': 80.0
    },
    'ozone': {
        'name': 'Surface Ozone (O₃)',
        'short': 'O₃',
        'unit': 'µg/m³',
        'source': 'Photochemical reaction of NOx and VOCs under intense sunlight',
        'cpcb_standard_24h': 100.0 # 8-hr standard in µg/m³
    }
}

def calculate_single_subindex(pollutant_key, concentration):
    """
    Calculate the sub-index for a single pollutant using CPCB piecewise linear interpolation:
    I = [(I_hi - I_lo) / (B_hi - B_lo)] * (C - B_lo) + I_lo
    """
    if concentration is None or concentration < 0:
        return None
    
    # Open-Meteo returns CO in µg/m³; CPCB formula uses mg/m³
    c_val = (concentration / 1000.0) if pollutant_key == 'carbon_monoxide' else concentration
    
    table = CPCB_BREAKPOINTS.get(pollutant_key)
    if not table:
        return None
    
    for b_lo, b_hi, i_lo, i_hi in table:
        if b_lo <= c_val <= b_hi:
            sub = ((i_hi - i_lo) / (b_hi - b_lo)) * (c_val - b_lo) + i_lo
            return max(0, min(500, round(sub)))
            
    # If concentration exceeds highest breakpoint, extrapolate up to 500
    last_b_lo, last_b_hi, last_i_lo, last_i_hi = table[-1]
    if c_val > last_b_hi:
        sub = ((last_i_hi - last_i_lo) / (last_b_hi - last_b_lo)) * (c_val - last_b_lo) + last_i_lo
        return min(500, max(401, round(sub)))
        
    return 0

def calculate_cpcb_aqi(pollutants_dict):
    """
    Calculates sub-indices for all available pollutants and returns:
    - aqi: maximum sub-index (overall Indian NAQI)
    - sub_indices: dict of sub-index for each pollutant
    - dominant_pollutant: pollutant with highest sub-index
    - category, color, description, recommendations
    """
    sub_indices = {}
    valid_count = 0
    
    for key in ['pm2_5', 'pm10', 'nitrogen_dioxide', 'sulphur_dioxide', 'carbon_monoxide', 'ozone']:
        raw_val = pollutants_dict.get(key)
        if raw_val is not None:
            sub = calculate_single_subindex(key, raw_val)
            if sub is not None:
                sub_indices[key] = sub
                valid_count += 1
                
    if not sub_indices:
        return None
        
    dominant_key = max(sub_indices, key=sub_indices.get)
    overall_aqi = sub_indices[dominant_key]
    
    cat_info = get_cpcb_category(overall_aqi)
    
    return {
        'aqi': overall_aqi,
        'dominant_pollutant': dominant_key,
        'dominant_pollutant_name': POLLUTANT_METADATA.get(dominant_key, {}).get('name', dominant_key),
        'dominant_pollutant_short': POLLUTANT_METADATA.get(dominant_key, {}).get('short', dominant_key),
        'sub_indices': sub_indices,
        'category': cat_info['category'],
        'color': cat_info['color'],
        'badge_class': cat_info['badge_class'],
        'health_impact': cat_info['health_impact'],
        'recommendation': cat_info['recommendation']
    }

def get_cpcb_category(aqi_value):
    """Return category and health advice according to CPCB NAQI standard."""
    if aqi_value is None:
        return {'category': 'Unknown', 'color': '#6c757d', 'badge_class': 'badge-secondary', 'health_impact': 'No data', 'recommendation': 'Data not available.'}
    
    if aqi_value <= 50:
        return {
            'category': 'Good',
            'color': '#10b981', # Green
            'badge_class': 'badge-good',
            'health_impact': 'Minimal impact. Air quality is considered satisfactory.',
            'recommendation': {
                'general': 'Air quality is ideal for all normal outdoor activities.',
                'sensitive': 'No special restrictions needed for sensitive individuals.',
                'exercise': 'Great time for outdoor sports, cycling, and walking.',
                'action': 'Keep windows open for fresh ventilation.'
            }
        }
    elif aqi_value <= 100:
        return {
            'category': 'Satisfactory',
            'color': '#84cc16', # Light green / Lime
            'badge_class': 'badge-satisfactory',
            'health_impact': 'Minor breathing discomfort to sensitive people.',
            'recommendation': {
                'general': 'Acceptable air quality for most individuals.',
                'sensitive': 'Unusually sensitive individuals should monitor throat or eye irritation.',
                'exercise': 'Outdoor activities are generally safe.',
                'action': 'Normal daily routine with mild caution for severe asthmatics.'
            }
        }
    elif aqi_value <= 200:
        return {
            'category': 'Moderate',
            'color': '#f59e0b', # Yellow / Amber
            'badge_class': 'badge-moderate',
            'health_impact': 'Breathing discomfort to people with asthma, heart and lung diseases.',
            'recommendation': {
                'general': 'Healthy people may experience slight discomfort upon prolonged exposure.',
                'sensitive': 'Children, elderly, and those with lung/heart disease should limit strenuous outdoor activity.',
                'exercise': 'Opt for shorter or less strenuous outdoor workouts.',
                'action': 'Keep windows closed during peak traffic hours.'
            }
        }
    elif aqi_value <= 300:
        return {
            'category': 'Poor',
            'color': '#f97316', # Orange
            'badge_class': 'badge-poor',
            'health_impact': 'Breathing discomfort to most people on prolonged outdoor exposure.',
            'recommendation': {
                'general': 'Avoid long or heavy exertion outdoors. Consider wearing an N95 mask.',
                'sensitive': 'Sensitive groups must avoid prolonged outdoor activities.',
                'exercise': 'Move physical workouts indoors.',
                'action': 'Run indoor air purifiers and seal windows.'
            }
        }
    elif aqi_value <= 400:
        return {
            'category': 'Very Poor',
            'color': '#ef4444', # Red
            'badge_class': 'badge-very-poor',
            'health_impact': 'Respiratory illness to people on prolonged exposure. Pronounced effect on lung patients.',
            'recommendation': {
                'general': 'Avoid all prolonged outdoor physical exertion. Wear certified N95/N99 masks.',
                'sensitive': 'Remain strictly indoors. Keep rescue inhalers and medications handy.',
                'exercise': 'Strictly avoid all outdoor exercise.',
                'action': 'Use HEPA air purifiers indoors and avoid opening doors/windows.'
            }
        }
    else:
        return {
            'category': 'Severe',
            'color': '#7f1d1d', # Deep maroon / Dark red
            'badge_class': 'badge-severe',
            'health_impact': 'Affects healthy people and seriously impacts those with existing respiratory/cardiac diseases.',
            'recommendation': {
                'general': 'Health emergency alert. Everyone must minimize outdoor exposure.',
                'sensitive': 'High risk of acute symptoms. Stay in air-filtered indoor spaces.',
                'exercise': 'No outdoor activities permitted.',
                'action': 'Follow local civil and government advisories; seek medical attention if experiencing respiratory distress.'
            }
        }

def get_us_aqi_category(us_aqi_value):
    """Categorize official US EPA AQI (0 - 500)."""
    if us_aqi_value is None:
        return {'category': 'Unknown', 'color': '#6c757d', 'badge_class': 'badge-secondary'}
    
    val = round(us_aqi_value)
    if val <= 50:
        return {'category': 'Good', 'color': '#10b981', 'badge_class': 'badge-good'}
    elif val <= 100:
        return {'category': 'Moderate', 'color': '#eab308', 'badge_class': 'badge-moderate'}
    elif val <= 150:
        return {'category': 'Unhealthy for Sensitive Groups', 'color': '#f97316', 'badge_class': 'badge-poor'}
    elif val <= 200:
        return {'category': 'Unhealthy', 'color': '#ef4444', 'badge_class': 'badge-very-poor'}
    elif val <= 300:
        return {'category': 'Very Unhealthy', 'color': '#8b5cf6', 'badge_class': 'badge-severe'}
    else:
        return {'category': 'Hazardous', 'color': '#7f1d1d', 'badge_class': 'badge-hazardous'}

def get_european_aqi_category(eu_aqi_value):
    """Categorize official European Air Quality Index (EAQI: 0 - 100+)."""
    if eu_aqi_value is None:
        return {'category': 'Unknown', 'color': '#6c757d', 'badge_class': 'badge-secondary'}
    
    val = round(eu_aqi_value)
    if val <= 20:
        return {'category': 'Good', 'color': '#10b981', 'badge_class': 'badge-good'}
    elif val <= 40:
        return {'category': 'Fair', 'color': '#84cc16', 'badge_class': 'badge-satisfactory'}
    elif val <= 60:
        return {'category': 'Moderate', 'color': '#f59e0b', 'badge_class': 'badge-moderate'}
    elif val <= 80:
        return {'category': 'Poor', 'color': '#ef4444', 'badge_class': 'badge-very-poor'}
    elif val <= 100:
        return {'category': 'Very Poor', 'color': '#8b5cf6', 'badge_class': 'badge-severe'}
    else:
        return {'category': 'Extremely Poor', 'color': '#7f1d1d', 'badge_class': 'badge-hazardous'}
