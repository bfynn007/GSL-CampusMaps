/**
 * geo.js — real distances on a campus plan that has no survey of its own.
 *
 * Makola has a calibrated model (data/makola/geo.js), which sets GSL.geo first;
 * this file then does nothing. Every other campus gives its plan's scale:
 *
 *   GSL.campus.plan = { width, height, metresPerPixel }
 *
 * and this builds GSL.geo.toLatLon(x, y) from it, anchored at the campus's
 * first GPS reading. Only distances are taken from it (route.js measures
 * every link with it), so the plan is treated as north-up: the positions are
 * approximate, the distances follow the scale.
 */
(function (GSL) {
  'use strict';

  if (GSL.geo || !GSL.campus || !GSL.campus.plan || !GSL.campus.plan.metresPerPixel) return;

  var plan = GSL.campus.plan;
  var places = GSL.campus.places || {};
  var reading = Object.keys(places).map(function (id) { return places[id].gps; }).filter(Boolean)[0] || '0,0';
  var lat0 = Number(reading.split(',')[0]), lon0 = Number(reading.split(',')[1]);
  var M_PER_DEG = 111320;
  var perLon = M_PER_DEG * Math.cos(lat0 * Math.PI / 180);

  GSL.geo = {
    /** Plan pixels to [lat, lon]: metres from the plan's centre, north-up. */
    toLatLon: function (x, y) {
      var east = (x - plan.width / 2) * plan.metresPerPixel;
      var north = (plan.height / 2 - y) * plan.metresPerPixel;
      return [lat0 + north / M_PER_DEG, lon0 + east / perLon];
    }
  };
}(window.GSL));
