"""
app.py - Main Flask Application for Air Quality Index (AQI) Monitoring & Analysis System
Connects Open-Meteo Air Quality & Geocoding APIs, CPCB AQI Calculation, and SQLite Database.
"""

import os
import requests
from datetime import datetime
from flask import Flask, render_template, request, jsonify, send_file
import io
import zipfile

from database import init_db, save_reading, get_history, clear_history, get_favorites, add_favorite, remove_favorite
from aqi_calculator import (
    calculate_cpcb_aqi,
    get_cpcb_category,
    get_us_aqi_category,
    get_european_aqi_category,
    POLLUTANT_METADATA
)

app = Flask(
    __name__,
    template_folder=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'templates'),
    static_folder=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static')
)

# API Endpoints
OPEN_METEO_AQ_URL = os.environ.get('OPEN_METEO_AIR_QUALITY_URL', 'https://air-quality-api.open-meteo.com/v1/air-quality')
OPEN_METEO_GEO_URL = os.environ.get('OPEN_METEO_GEOCODING_URL', 'https://geocoding-api.open-meteo.com/v1/search')

# Default Location: New Delhi, India
DEFAULT_LOCATION = {
    'name': 'New Delhi',
    'country': 'India',
    'admin1': 'Delhi',
    'latitude': 28.6139,
    'longitude': 77.2090
}

# Initialize Database on Startup
init_db()


@app.route('/')
def index():
    """Render the dashboard user interface."""
    return render_template('index.html', default_city=DEFAULT_LOCATION['name'])


@app.route('/api/search-cities', methods=['GET'])
def search_cities():
    """
    Search cities using Open-Meteo Geocoding API for autocomplete.
    Query param: q (e.g. 'Delhi', 'London', 'Tokyo')
    """
    query = request.args.get('q', '').strip()
    if not query or len(query) < 2:
        return jsonify({'success': False, 'results': [], 'message': 'Query must be at least 2 characters.'})

    try:
        resp = requests.get(
            OPEN_METEO_GEO_URL,
            params={'name': query, 'count': 8, 'language': 'en', 'format': 'json'},
            timeout=8
        )
        if resp.status_code != 200:
            return jsonify({'success': False, 'results': [], 'error': f'Geocoding API responded with HTTP {resp.status_code}'}), 502

        data = resp.json()
        results = []
        for item in data.get('results', []):
            label_parts = [item.get('name', '')]
            if item.get('admin1'):
                label_parts.append(item.get('admin1'))
            if item.get('country'):
                label_parts.append(item.get('country'))

            results.append({
                'name': item.get('name'),
                'display_name': ', '.join(label_parts),
                'admin1': item.get('admin1', ''),
                'country': item.get('country', ''),
                'latitude': item.get('latitude'),
                'longitude': item.get('longitude'),
                'timezone': item.get('timezone', 'UTC')
            })

        return jsonify({'success': True, 'results': results})

    except requests.exceptions.RequestException as e:
        return jsonify({'success': False, 'results': [], 'error': f'Network error contacting geocoding service: {str(e)}'}), 503


@app.route('/api/air-quality', methods=['GET'])
def get_air_quality():
    """
    Fetch air quality data for a specified location (by city name OR lat/lon).
    Calculates Indian CPCB NAQI, extracts official US EPA AQI & European AQI,
    and returns hourly trends (historical actuals vs forecast).
    """
    city_query = request.args.get('city', '').strip()
    lat_param = request.args.get('lat')
    lon_param = request.args.get('lon')

    location_info = dict(DEFAULT_LOCATION)

    try:
        # Determine coordinates: either from city name or direct coordinates
        if city_query:
            geo_resp = requests.get(
                OPEN_METEO_GEO_URL,
                params={'name': city_query, 'count': 1, 'language': 'en', 'format': 'json'},
                timeout=8
            )
            if geo_resp.status_code == 200:
                geo_data = geo_resp.json()
                results = geo_data.get('results', [])
                if not results:
                    return jsonify({
                        'success': False,
                        'error': f'Could not find location matching "{city_query}". Please check spelling or enter coordinates.'
                    }), 404

                first = results[0]
                location_info = {
                    'name': first.get('name', city_query),
                    'country': first.get('country', ''),
                    'admin1': first.get('admin1', ''),
                    'latitude': round(first.get('latitude'), 4),
                    'longitude': round(first.get('longitude'), 4),
                    'timezone': first.get('timezone', 'auto')
                }
            else:
                return jsonify({'success': False, 'error': 'Geocoding service unavailable'}), 502

        elif lat_param is not None and lon_param is not None:
            try:
                lat = float(lat_param)
                lon = float(lon_param)
                if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
                    return jsonify({'success': False, 'error': 'Latitude must be [-90, 90] and Longitude [-180, 180].'}), 400

                location_info = {
                    'name': f'Coordinates ({lat:.2f}, {lon:.2f})',
                    'country': 'Custom Coordinates',
                    'admin1': '',
                    'latitude': lat,
                    'longitude': lon,
                    'timezone': 'auto'
                }
            except ValueError:
                return jsonify({'success': False, 'error': 'Latitude and longitude must be valid floating numbers.'}), 400

        # Query Open-Meteo Air Quality API
        # Pollutants requested: PM10, PM2.5, CO, NO2, SO2, O3, US AQI, European AQI
        aq_params = {
            'latitude': location_info['latitude'],
            'longitude': location_info['longitude'],
            'current': 'pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi',
            'hourly': 'pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi',
            'timezone': 'auto',
            'past_days': 1,
            'forecast_days': 2
        }

        aq_resp = requests.get(OPEN_METEO_AQ_URL, params=aq_params, timeout=10)
        if aq_resp.status_code != 200:
            return jsonify({
                'success': False,
                'error': f'Air quality data service returned HTTP {aq_resp.status_code}. Please try again later.'
            }), 502

        aq_data = aq_resp.json()
        current_data = aq_data.get('current', {})
        current_units = aq_data.get('current_units', {})
        hourly_data = aq_data.get('hourly', {})

        if not current_data:
            return jsonify({'success': False, 'error': 'No current air quality data returned for this location.'}), 404

        # Extract current pollutant concentrations
        pm25_val = current_data.get('pm2_5')
        pm10_val = current_data.get('pm10')
        co_val = current_data.get('carbon_monoxide') # in µg/m³
        no2_val = current_data.get('nitrogen_dioxide')
        so2_val = current_data.get('sulphur_dioxide')
        o3_val = current_data.get('ozone')

        # Convert CO from µg/m³ to mg/m³ for display and standard reporting
        co_mg = round(co_val / 1000.0, 3) if co_val is not None else None

        # 1. Indian National AQI (CPCB) Calculation
        pollutants_for_cpcb = {
            'pm2_5': pm25_val,
            'pm10': pm10_val,
            'carbon_monoxide': co_val,
            'nitrogen_dioxide': no2_val,
            'sulphur_dioxide': so2_val,
            'ozone': o3_val
        }
        cpcb_result = calculate_cpcb_aqi(pollutants_for_cpcb)

        # 2. Official US EPA AQI from API
        us_aqi_raw = current_data.get('us_aqi')
        us_cat = get_us_aqi_category(us_aqi_raw)

        # 3. Official European AQI (EAQI) from API
        eu_aqi_raw = current_data.get('european_aqi')
        eu_cat = get_european_aqi_category(eu_aqi_raw)

        # Build Pollutant details list
        pollutants_summary = [
            {
                'key': 'pm2_5',
                'name': 'PM2.5',
                'full_name': 'Fine Particulate Matter (≤ 2.5 µm)',
                'value': pm25_val,
                'unit': 'µg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('pm2_5') if cpcb_result else None,
                'standard_24h': 60.0,
                'source': POLLUTANT_METADATA['pm2_5']['source']
            },
            {
                'key': 'pm10',
                'name': 'PM10',
                'full_name': 'Coarse Particulate Matter (≤ 10 µm)',
                'value': pm10_val,
                'unit': 'µg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('pm10') if cpcb_result else None,
                'standard_24h': 100.0,
                'source': POLLUTANT_METADATA['pm10']['source']
            },
            {
                'key': 'nitrogen_dioxide',
                'name': 'NO₂',
                'full_name': 'Nitrogen Dioxide',
                'value': no2_val,
                'unit': 'µg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('nitrogen_dioxide') if cpcb_result else None,
                'standard_24h': 80.0,
                'source': POLLUTANT_METADATA['nitrogen_dioxide']['source']
            },
            {
                'key': 'sulphur_dioxide',
                'name': 'SO₂',
                'full_name': 'Sulphur Dioxide',
                'value': so2_val,
                'unit': 'µg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('sulphur_dioxide') if cpcb_result else None,
                'standard_24h': 80.0,
                'source': POLLUTANT_METADATA['sulphur_dioxide']['source']
            },
            {
                'key': 'carbon_monoxide',
                'name': 'CO',
                'full_name': 'Carbon Monoxide',
                'value': co_mg, # mg/m³
                'raw_ug': co_val,
                'unit': 'mg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('carbon_monoxide') if cpcb_result else None,
                'standard_24h': 2.0,
                'source': POLLUTANT_METADATA['carbon_monoxide']['source']
            },
            {
                'key': 'ozone',
                'name': 'O₃',
                'full_name': 'Tropospheric Ozone',
                'value': o3_val,
                'unit': 'µg/m³',
                'cpcb_subindex': cpcb_result['sub_indices'].get('ozone') if cpcb_result else None,
                'standard_24h': 100.0,
                'source': POLLUTANT_METADATA['ozone']['source']
            }
        ]

        # Process Hourly Time Series (distinguish actual historical observations from forecast)
        current_time_str = current_data.get('time', '')
        hourly_times = hourly_data.get('time', [])
        hourly_us_aqi = hourly_data.get('us_aqi', [])
        hourly_eu_aqi = hourly_data.get('european_aqi', [])
        hourly_pm25 = hourly_data.get('pm2_5', [])
        hourly_pm10 = hourly_data.get('pm10', [])
        hourly_no2 = hourly_data.get('nitrogen_dioxide', [])
        hourly_so2 = hourly_data.get('sulphur_dioxide', [])
        hourly_co = hourly_data.get('carbon_monoxide', [])
        hourly_o3 = hourly_data.get('ozone', [])

        # Calculate CPCB NAQI for each hourly point
        hourly_cpcb_aqi = []
        for i in range(len(hourly_times)):
            pt_pollutants = {
                'pm2_5': hourly_pm25[i] if i < len(hourly_pm25) else None,
                'pm10': hourly_pm10[i] if i < len(hourly_pm10) else None,
                'carbon_monoxide': hourly_co[i] if i < len(hourly_co) else None,
                'nitrogen_dioxide': hourly_no2[i] if i < len(hourly_no2) else None,
                'sulphur_dioxide': hourly_so2[i] if i < len(hourly_so2) else None,
                'ozone': hourly_o3[i] if i < len(hourly_o3) else None
            }
            res = calculate_cpcb_aqi(pt_pollutants)
            hourly_cpcb_aqi.append(res['aqi'] if res else None)

        # Distinguish Observation vs Forecast
        hourly_types = []
        for t in hourly_times:
            if current_time_str and t <= current_time_str:
                hourly_types.append('Observation / Past')
            else:
                hourly_types.append('Forecast Model')

        # Convert CO hourly from µg/m³ to mg/m³
        hourly_co_mg = [round(c / 1000.0, 3) if c is not None else None for c in hourly_co]

        # Save to SQLite Database
        saved_reading_data = {
            'location_name': location_info['name'],
            'country': location_info.get('country', ''),
            'latitude': location_info['latitude'],
            'longitude': location_info['longitude'],
            'aqi_in': cpcb_result['aqi'] if cpcb_result else None,
            'aqi_us': us_aqi_raw,
            'aqi_eu': eu_aqi_raw,
            'category_in': cpcb_result['category'] if cpcb_result else 'N/A',
            'category_us': us_cat['category'],
            'dominant_pollutant': cpcb_result['dominant_pollutant_short'] if cpcb_result else 'N/A',
            'pm25': pm25_val,
            'pm10': pm10_val,
            'co': co_mg,
            'no2': no2_val,
            'so2': so2_val,
            'o3': o3_val,
            'timestamp': current_time_str or datetime.now().isoformat()
        }
        try:
            save_reading(saved_reading_data)
        except Exception as db_err:
            app.logger.warning(f"Database save warning: {db_err}")

        # Assemble Full Response
        response_payload = {
            'success': True,
            'location': location_info,
            'timestamp': current_time_str,
            'server_time': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            'elevation': aq_data.get('elevation', 0),
            'timezone': aq_data.get('timezone', 'UTC'),
            'timezone_abbreviation': aq_data.get('timezone_abbreviation', ''),

            # Standards and Scales
            'scales': {
                'indian_cpcb': {
                    'name': 'Indian National AQI (CPCB)',
                    'aqi': cpcb_result['aqi'] if cpcb_result else None,
                    'category': cpcb_result['category'] if cpcb_result else 'N/A',
                    'color': cpcb_result['color'] if cpcb_result else '#6c757d',
                    'badge_class': cpcb_result['badge_class'] if cpcb_result else 'badge-secondary',
                    'dominant_pollutant': cpcb_result['dominant_pollutant_short'] if cpcb_result else 'N/A',
                    'dominant_pollutant_name': cpcb_result['dominant_pollutant_name'] if cpcb_result else 'N/A',
                    'health_impact': cpcb_result['health_impact'] if cpcb_result else '',
                    'recommendation': cpcb_result['recommendation'] if cpcb_result else {},
                    'method': 'Calculated sub-index maximum using official CPCB piecewise linear interpolation'
                },
                'us_epa': {
                    'name': 'US EPA Air Quality Index',
                    'aqi': us_aqi_raw,
                    'category': us_cat['category'],
                    'color': us_cat['color'],
                    'badge_class': us_cat['badge_class'],
                    'method': 'Official US AQI provided directly by Open-Meteo atmospheric model'
                },
                'european_eaqi': {
                    'name': 'European Air Quality Index (EAQI)',
                    'aqi': eu_aqi_raw,
                    'category': eu_cat['category'],
                    'color': eu_cat['color'],
                    'badge_class': eu_cat['badge_class'],
                    'method': 'Official European AQI provided directly by Open-Meteo atmospheric model'
                }
            },

            'pollutants': pollutants_summary,

            'hourly_trends': {
                'times': hourly_times,
                'data_types': hourly_types,
                'cpcb_aqi': hourly_cpcb_aqi,
                'us_aqi': hourly_us_aqi,
                'european_aqi': hourly_eu_aqi,
                'pm2_5': hourly_pm25,
                'pm10': hourly_pm10,
                'nitrogen_dioxide': hourly_no2,
                'sulphur_dioxide': hourly_so2,
                'carbon_monoxide_mg': hourly_co_mg,
                'ozone': hourly_o3
            },

            'data_source': {
                'provider': 'Open-Meteo Air Quality API',
                'model': 'Copernicus Atmosphere Monitoring Service (CAMS) & European Centre for Medium-Range Weather Forecasts (ECMWF)',
                'license': 'Open Data / Attribution Required',
                'disclaimer': 'Health recommendations and index categories are for informational purposes and do not replace official emergency medical advice or municipal alerts.'
            }
        }

        return jsonify(response_payload)

    except requests.exceptions.Timeout:
        return jsonify({'success': False, 'error': 'Open-Meteo API request timed out. Please check your internet connection and try again.'}), 504
    except requests.exceptions.RequestException as e:
        return jsonify({'success': False, 'error': f'Network communication failure: {str(e)}'}), 503
    except Exception as e:
        app.logger.error(f"Internal error processing air quality: {e}", exc_info=True)
        return jsonify({'success': False, 'error': f'An unexpected server error occurred: {str(e)}'}), 500


@app.route('/api/history', methods=['GET'])
def fetch_history():
    """Return recent historical queries stored in SQLite."""
    try:
        limit = request.args.get('limit', 15, type=int)
        records = get_history(limit=limit)
        return jsonify({'success': True, 'history': records})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/history/clear', methods=['POST'])
def clear_search_history():
    """Clear all records from SQLite history."""
    try:
        clear_history()
        return jsonify({'success': True, 'message': 'History cleared successfully.'})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/favorites', methods=['GET'])
def list_favorites():
    """Return user bookmarked locations."""
    try:
        favs = get_favorites()
        return jsonify({'success': True, 'favorites': favs})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/favorites', methods=['POST'])
def save_favorite():
    """Save a location to favorites."""
    try:
        data = request.get_json() or {}
        name = data.get('name', '').strip()
        lat = data.get('latitude')
        lon = data.get('longitude')

        if not name or lat is None or lon is None:
            return jsonify({'success': False, 'error': 'Missing name, latitude, or longitude.'}), 400

        fav_id = add_favorite(name, float(lat), float(lon))
        return jsonify({'success': True, 'id': fav_id, 'message': 'Location saved to favorites.'})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/favorites/<int:fav_id>', methods=['DELETE'])
def delete_favorite(fav_id):
    """Delete a favorite by ID."""
    try:
        remove_favorite(fav_id)
        return jsonify({'success': True, 'message': 'Favorite removed.'})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/health-check', methods=['GET'])
def health_check():
    """Health check endpoint for testing deployment and server status."""
    return jsonify({
        'status': 'healthy',
        'app': 'Air Quality Index (AQI) Monitoring & Analysis System',
        'database': 'SQLite operational',
        'default_location': DEFAULT_LOCATION['name'],
        'server_time': datetime.now().isoformat()
    })


@app.route('/download-zip', methods=['GET'])
def download_project_zip():
    """
    Package and download the entire air-quality-index project as a zip archive.
    """
    base_dir = os.path.dirname(os.path.abspath(__file__))
    memory_file = io.BytesIO()

    with zipfile.ZipFile(memory_file, 'w', zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(base_dir):
            dirs[:] = [d for d in dirs if d not in ('__pycache__', '.git', 'venv')]
            for file in files:
                if file.endswith(('.pyc', '.zip')):
                    continue
                file_path = os.path.join(root, file)
                arcname = os.path.join('air-quality-index', os.path.relpath(file_path, base_dir))
                zf.write(file_path, arcname)

    memory_file.seek(0)
    return send_file(
        memory_file,
        mimetype='application/zip',
        as_attachment=True,
        download_name='air-quality-index.zip'
    )


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    host = os.environ.get('HOST', '127.0.0.1')
    print(f"\n=======================================================")
    print(f"  Air Quality Index (AQI) Monitoring & Analysis System ")
    print(f"  Running on: http://{host}:{port}")
    print(f"  Default Location: {DEFAULT_LOCATION['name']}, {DEFAULT_LOCATION['country']}")
    print(f"=======================================================\n")
    app.run(host=host, port=port, debug=True)
