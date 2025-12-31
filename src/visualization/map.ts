import L from 'leaflet';
import type { GeoPoint, GeoQuery, SearchResult, Region } from '../types';

export class MapVisualization {
  private map: L.Map;
  private allPointsLayer: L.LayerGroup;
  private queryCenterMarker: L.Marker | null = null;
  private queryCircle: L.Circle | null = null;
  private regionsLayer: L.LayerGroup;
  private candidatesLayer: L.LayerGroup;
  private resultsLayer: L.LayerGroup;

  constructor(containerId: string) {
    // Default to Bangalore, India
    this.map = L.map(containerId).setView([12.9716, 77.5946], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
    }).addTo(this.map);

    this.allPointsLayer = L.layerGroup().addTo(this.map);
    this.regionsLayer = L.layerGroup().addTo(this.map);
    this.candidatesLayer = L.layerGroup().addTo(this.map);
    this.resultsLayer = L.layerGroup().addTo(this.map);
  }

  setAllPoints(points: GeoPoint[]): void {
    this.allPointsLayer.clearLayers();
    
    // For performance, only render a sample of points if there are too many
    const maxPointsToRender = 5000;
    const pointsToRender = points.length > maxPointsToRender 
      ? points.filter((_, i) => i % Math.ceil(points.length / maxPointsToRender) === 0)
      : points;
    
    pointsToRender.forEach((point) => {
      L.circleMarker([point.lat, point.lon], {
        radius: 2,
        fillColor: '#999',
        color: '#999',
        weight: 1,
        opacity: 0.4,
        fillOpacity: 0.2,
      }).addTo(this.allPointsLayer);
    });
  }

  setQuery(query: GeoQuery): void {
    // Update query center marker
    if (this.queryCenterMarker) {
      this.map.removeLayer(this.queryCenterMarker);
    }
    this.queryCenterMarker = L.marker([query.center.lat, query.center.lon], {
      icon: L.divIcon({
        className: 'query-center-marker',
        html: '<div style="width: 12px; height: 12px; background: red; border-radius: 50%; border: 2px solid white;"></div>',
        iconSize: [12, 12],
      }),
    }).addTo(this.map);

    // Update query circle
    if (this.queryCircle) {
      this.map.removeLayer(this.queryCircle);
    }
    this.queryCircle = L.circle([query.center.lat, query.center.lon], {
      radius: query.radiusMeters,
      color: '#ff0000',
      fillColor: '#ff0000',
      fillOpacity: 0.2,
      weight: 2,
    }).addTo(this.map);
  }

  setSearchResult(result: SearchResult): void {
    // Clear previous results
    this.regionsLayer.clearLayers();
    this.candidatesLayer.clearLayers();
    this.resultsLayer.clearLayers();

    // Draw visited regions with different styles based on type
    result.visitedRegions.forEach((region) => {
      const bounds = region.bounds;
      const isQuadtree = region.type === 'quadtree-node';
      const isHexagon = region.type === 'hexagon';
      
      if (isHexagon && region.center) {
        // Draw hexagon for H3
        // Calculate hexagon size from bounds - use the smaller dimension to ensure it fits
        const latSpan = bounds.maxLat - bounds.minLat;
        const lonSpan = bounds.maxLon - bounds.minLon;
        // Use average and scale to fit nicely within bounds
        const hexSize = Math.min(latSpan, lonSpan) * 0.5;
        
        const hexPoints = this.createHexagon(region.center.lat, region.center.lon, hexSize);
        
        const hexagon = L.polygon(hexPoints, {
          color: '#ff6b9d', // Pink/magenta color for H3 hexagons
          fillColor: '#ff6b9d',
          fillOpacity: 0.25,
          weight: 3,
          opacity: 1,
        });
        hexagon.addTo(this.regionsLayer);
      } else {
        // Draw rectangle for other types
        const rectangle = L.rectangle(
          [
            [bounds.minLat, bounds.minLon],
            [bounds.maxLat, bounds.maxLon],
          ],
          {
            color: isQuadtree ? '#0066ff' : '#0099ff',
            fillColor: isQuadtree ? 'transparent' : '#0099ff', // Quadtree: outline only for visibility
            fillOpacity: isQuadtree ? 0 : 0.1, // No fill for quadtree
            weight: isQuadtree ? 2.5 : 2,
            opacity: isQuadtree ? 1 : 0.8, // Full opacity for quadtree outlines
            dashArray: isQuadtree ? undefined : '5, 5',
          }
        );
        rectangle.addTo(this.regionsLayer);
      }
    });

    // Draw candidate points (yellow)
    result.candidates.forEach((point) => {
      L.circleMarker([point.lat, point.lon], {
        radius: 4,
        fillColor: '#ffd700',
        color: '#ffaa00',
        weight: 1.5,
        opacity: 0.8,
        fillOpacity: 0.7,
      }).addTo(this.candidatesLayer);
    });

    // Draw final result points (green) - these passed exact distance filtering
    result.results.forEach((point) => {
      L.circleMarker([point.lat, point.lon], {
        radius: 5,
        fillColor: '#00cc00',
        color: '#00aa00',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9,
      }).addTo(this.resultsLayer);
    });
  }

  /**
   * Create hexagon polygon points around a center.
   * Uses flat-top hexagon orientation (like H3).
   */
  private createHexagon(centerLat: number, centerLon: number, sizeDegrees: number): [number, number][] {
    const points: [number, number][] = [];
    
    // Size is already in degrees, use it directly
    const radius = sizeDegrees;
    
    // Account for longitude compression at this latitude
    const lonFactor = 1 / Math.cos(centerLat * Math.PI / 180);
    
    // Create 6 points of a flat-top hexagon
    // Start from top (north) and go clockwise
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI * 2) / 6 - Math.PI / 2; // Start from top (-90 degrees)
      const lat = centerLat + radius * Math.cos(angle);
      const lon = centerLon + radius * Math.sin(angle) * lonFactor;
      points.push([lat, lon]);
    }
    
    return points;
  }

  onMapClick(callback: (lat: number, lon: number) => void): void {
    this.map.on('click', (e: L.LeafletMouseEvent) => {
      callback(e.latlng.lat, e.latlng.lng);
    });
  }

  getCenter(): { lat: number; lon: number } {
    const center = this.map.getCenter();
    return { lat: center.lat, lon: center.lng };
  }
}

