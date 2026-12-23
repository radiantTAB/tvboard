/* Open-Meteo weather + geocoding. No API key required. */
(function (global) {
  'use strict';
  var T = global.TVB;

  // WMO weather interpretation codes → category + label
  function describe(code) {
    code = Number(code);
    if (code === 0) return { cat: 'clear', label: 'Clear' };
    if (code === 1) return { cat: 'clear', label: 'Mostly Clear' };
    if (code === 2) return { cat: 'partly', label: 'Partly Cloudy' };
    if (code === 3) return { cat: 'cloudy', label: 'Overcast' };
    if (code === 45 || code === 48) return { cat: 'fog', label: 'Fog' };
    if (code >= 51 && code <= 57) return { cat: 'drizzle', label: code >= 56 ? 'Freezing Drizzle' : 'Drizzle' };
    if (code >= 61 && code <= 67) return { cat: 'rain', label: code >= 66 ? 'Freezing Rain' : code === 61 ? 'Light Rain' : code === 63 ? 'Rain' : 'Heavy Rain' };
    if (code >= 71 && code <= 77) return { cat: 'snow', label: code === 71 ? 'Light Snow' : code === 73 ? 'Snow' : code === 75 ? 'Heavy Snow' : 'Snow Grains' };
    if (code >= 80 && code <= 82) return { cat: 'rain', label: code === 82 ? 'Violent Showers' : 'Showers' };
    if (code === 85 || code === 86) return { cat: 'snow', label: 'Snow Showers' };
    if (code === 95) return { cat: 'thunder', label: 'Thunderstorm' };
    if (code === 96 || code === 99) return { cat: 'thunder', label: 'Thunderstorm w/ Hail' };
    return { cat: 'cloudy', label: 'Cloudy' };
  }

  // Inline SVG icons; `night` swaps the sun for a moon on clear/partly.
  function icon(cat, night) {
    var sun = '<circle cx="32" cy="32" r="11" class="w-sun"/><g class="w-sun" stroke-width="3.5" stroke-linecap="round">' +
      '<line x1="32" y1="8" x2="32" y2="14"/><line x1="32" y1="50" x2="32" y2="56"/><line x1="8" y1="32" x2="14" y2="32"/><line x1="50" y1="32" x2="56" y2="32"/>' +
      '<line x1="15" y1="15" x2="19.2" y2="19.2"/><line x1="44.8" y1="44.8" x2="49" y2="49"/><line x1="15" y1="49" x2="19.2" y2="44.8"/><line x1="44.8" y1="19.2" x2="49" y2="15"/></g>';
    var moon = '<path class="w-moon" d="M40 12a18 18 0 1 0 12 30A15 15 0 0 1 40 12z"/>';
    var cloud = '<path class="w-cloud" d="M20 50h26a10 10 0 0 0 1.5-19.9A14 14 0 0 0 20.6 30 10 10 0 0 0 20 50z"/>';
    var cloudSmall = '<path class="w-cloud" d="M24 54h24a9 9 0 0 0 1.2-17.9A12 12 0 0 0 25 36.5 9 9 0 0 0 24 54z"/>';
    var rain = '<g class="w-rain" stroke-width="3.5" stroke-linecap="round"><line x1="24" y1="56" x2="21" y2="62"/><line x1="33" y1="56" x2="30" y2="62"/><line x1="42" y1="56" x2="39" y2="62"/></g>';
    var drizzle = '<g class="w-rain" stroke-width="3" stroke-linecap="round"><line x1="26" y1="56" x2="25" y2="59"/><line x1="34" y1="56" x2="33" y2="59"/><line x1="42" y1="56" x2="41" y2="59"/></g>';
    var snow = '<g class="w-snow"><circle cx="24" cy="58" r="2.4"/><circle cx="33" cy="60" r="2.4"/><circle cx="42" cy="58" r="2.4"/></g>';
    var bolt = '<path class="w-bolt" d="M34 50l-6 12h6l-3 10 10-14h-6l4-8z"/>';
    var fog = '<g class="w-fog" stroke-width="3.5" stroke-linecap="round"><line x1="14" y1="40" x2="50" y2="40"/><line x1="18" y1="48" x2="46" y2="48"/><line x1="22" y1="56" x2="42" y2="56"/></g>';
    var body;
    switch (cat) {
      case 'clear': body = night ? moon : sun; break;
      case 'partly': body = (night ? '<g transform="translate(-6,-8) scale(0.8)">' + moon + '</g>' : '<g transform="translate(-8,-10) scale(0.75)">' + sun + '</g>') + cloudSmall; break;
      case 'cloudy': body = cloud; break;
      case 'fog': body = '<g transform="translate(0,-14)">' + cloud + '</g>' + fog; break;
      case 'drizzle': body = '<g transform="translate(0,-8)">' + cloud + '</g>' + drizzle; break;
      case 'rain': body = '<g transform="translate(0,-8)">' + cloud + '</g>' + rain; break;
      case 'snow': body = '<g transform="translate(0,-8)">' + cloud + '</g>' + snow; break;
      case 'thunder': body = '<g transform="translate(0,-12)">' + cloud + '</g>' + bolt; break;
      default: body = cloud;
    }
    return '<svg viewBox="0 0 64 72" class="w-icon w-' + cat + '" aria-hidden="true">' + body + '</svg>';
  }

  function forecastUrl(lat, lon, units) {
    var p = [
      'latitude=' + encodeURIComponent(lat),
      'longitude=' + encodeURIComponent(lon),
      'current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation',
      'hourly=temperature_2m,weather_code,precipitation_probability,is_day',
      'daily=temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset,precipitation_probability_max',
      'temperature_unit=' + (units === 'c' ? 'celsius' : 'fahrenheit'),
      'wind_speed_unit=mph',
      'precipitation_unit=inch',
      'timezone=auto',
      'forecast_days=3'
    ];
    return 'https://api.open-meteo.com/v1/forecast?' + p.join('&');
  }

  function fetchWeather(loc, units) {
    return T.fetchJson(forecastUrl(loc.lat, loc.lon, units), 15000).then(function (j) {
      var cur = j.current || {};
      var hourly = j.hourly || {};
      var daily = j.daily || {};
      var now = new Date();
      var hours = [];
      var times = hourly.time || [];
      // Open-Meteo hourly times are in the location's local time (timezone=auto). Parse as local.
      for (var i = 0; i < times.length; i++) {
        var t = new Date(times[i]);
        if (t.getTime() < now.getTime() - 3600000) continue; // skip past hours (keep the current one)
        hours.push({
          time: t,
          temp: Math.round(hourly.temperature_2m[i]),
          code: hourly.weather_code[i],
          pop: hourly.precipitation_probability ? hourly.precipitation_probability[i] : null,
          isDay: hourly.is_day ? hourly.is_day[i] === 1 : true
        });
        if (hours.length >= 24) break;
      }
      var today = {
        hi: daily.temperature_2m_max ? Math.round(daily.temperature_2m_max[0]) : null,
        lo: daily.temperature_2m_min ? Math.round(daily.temperature_2m_min[0]) : null,
        pop: daily.precipitation_probability_max ? daily.precipitation_probability_max[0] : null,
        sunrise: daily.sunrise ? new Date(daily.sunrise[0]) : null,
        sunset: daily.sunset ? new Date(daily.sunset[0]) : null,
        code: daily.weather_code ? daily.weather_code[0] : null
      };
      var days = [];
      for (var k = 1; k < (daily.time || []).length; k++) {
        days.push({
          date: new Date(daily.time[k] + 'T12:00:00'),
          hi: Math.round(daily.temperature_2m_max[k]), lo: Math.round(daily.temperature_2m_min[k]),
          code: daily.weather_code[k], pop: daily.precipitation_probability_max ? daily.precipitation_probability_max[k] : null
        });
      }
      return {
        fetchedAt: now,
        current: {
          temp: Math.round(cur.temperature_2m),
          feels: Math.round(cur.apparent_temperature),
          humidity: cur.relative_humidity_2m,
          code: cur.weather_code,
          isDay: cur.is_day === 1,
          wind: Math.round(cur.wind_speed_10m),
          gust: cur.wind_gusts_10m != null ? Math.round(cur.wind_gusts_10m) : null,
          windDir: cur.wind_direction_10m,
          precip: cur.precipitation
        },
        today: today,
        hours: hours,
        days: days,
        units: units
      };
    });
  }

  function windCompass(deg) {
    if (deg == null || isNaN(deg)) return '';
    var dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  }

  function geocode(query) {
    var url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(query) + '&count=10&language=en&format=json';
    return T.fetchJson(url, 15000).then(function (j) {
      return (j.results || []).map(function (r) {
        var parts = [r.name];
        if (r.admin1 && r.admin1 !== r.name) parts.push(r.admin1);
        if (r.country_code && r.country_code !== 'US') parts.push(r.country_code);
        return { name: parts.join(', '), lat: r.latitude, lon: r.longitude, country: r.country_code, admin1: r.admin1, population: r.population || 0 };
      });
    });
  }

  global.TVB.weather = { describe: describe, icon: icon, forecastUrl: forecastUrl, fetchWeather: fetchWeather, geocode: geocode, windCompass: windCompass };
})(window);
