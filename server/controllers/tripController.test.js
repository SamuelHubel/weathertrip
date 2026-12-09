import { describe, it, expect, vi, beforeEach } from 'vitest';

import geocodingService from '../services/geocodingService.js';
import getRoute from '../services/routingService.js';
import getIncidents from '../services/incidentService.js';
import getTrip from './tripController.js';
// Mock dependencies before importing the controller
const mockSave = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../services/geocodingService.js', () => ({
    default: {
        geocodeLocation: vi.fn(),
    },
}));

vi.mock('../services/routingService.js', () => ({
    default: vi.fn(),
}));

vi.mock('../services/incidentService.js', () => ({
    default: vi.fn(),
}));
const MOCK_INCIDENTS = [{ lat: 39, lon: -90, category: 8, description: 'Closed', road: 'I-70', delay: 0 }];

// mock database model to prevent actual database interactions during tests
vi.mock('../models/Trip.js', () => {
    function MockTrip(data) {
        Object.assign(this, data);
        this.save = mockSave;
    }
    return { default: MockTrip };
});

const userExists = vi.hoisted(() => vi.fn());
vi.mock('../models/User.js', () => ({ default: { exists: userExists } }));


// Helper to create a mock Express req/res pair
const mockReqRes = (body = {}) => {
    const req = { body };
    const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
    };
    return { req, res };
};

const MOCK_START_LOCATION = { lat: 40.7128, lon: -74.006 };
const MOCK_END_LOCATION   = { lat: 34.0522, lon: -118.2437 };
const MOCK_ROUTE = {
    distance: 4_500_000,
    duration: 144_000,
    geometry: [[40.7128, -74.006], [34.0522, -118.2437]],
    weatherPoints: [
        [40.7128, -74.006],    
        [34.0522, -118.2437],
    ],
};

describe('getTrip', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        userExists.mockResolvedValue({ _id: 'u1' });
    });

    // ── Validation ────────────────────────────────────────────────────────────

    describe('request validation', () => {
        it('returns 400 when start is missing', async () => {
            const { req, res } = mockReqRes({ end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Missing start or end location' });
        });

        it('returns 400 when end is missing', async () => {
            const { req, res } = mockReqRes({ start: 'New York' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Missing start or end location' });
        });

        it('returns 400 when both start and end are missing', async () => {
            const { req, res } = mockReqRes({});
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Missing start or end location' });
        });

        it('returns 400 for a location that is not a string or is too long', async () => {
            for (const start of [{ a: 1 }, 'x'.repeat(201)]) {
                const { req, res } = mockReqRes({ start, end: 'Los Angeles' });
                await getTrip(req, res);

                expect(res.status).toHaveBeenCalledWith(400);
                expect(res.json).toHaveBeenCalledWith({ error: 'Invalid start or end location' });
            }
            expect(geocodingService.geocodeLocation).not.toHaveBeenCalled();
        });

        it('returns 400 for a blank location without geocoding it', async () => {
            const { req, res } = mockReqRes({ start: '   ', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid start or end location' });
            expect(geocodingService.geocodeLocation).not.toHaveBeenCalledWith('   ');
        });

        it('does not call geocoding when validation fails', async () => {
            const { req, res } = mockReqRes({ start: 'New York' });
            await getTrip(req, res);

            expect(geocodingService.geocodeLocation).not.toHaveBeenCalled();
        });
    });

    // ── Geocoding failures ────────────────────────────────────────────────────

    describe('geocoding failures', () => {
        it('returns 400 when start cannot be geocoded', async () => {
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(MOCK_END_LOCATION);

            const { req, res } = mockReqRes({ start: 'Nowhere', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid start or end location' });
        });

        it('returns 400 when end cannot be geocoded', async () => {
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(MOCK_START_LOCATION)
                .mockResolvedValueOnce(null);

            const { req, res } = mockReqRes({ start: 'New York', end: 'Nowhere' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid start or end location' });
        });

        it('returns 400 when both locations fail to geocode', async () => {
            geocodingService.geocodeLocation.mockResolvedValue(null);

            const { req, res } = mockReqRes({ start: 'Nowhere', end: 'Also Nowhere' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid start or end location' });
        });

        it('does not call getRoute when geocoding fails', async () => {
            geocodingService.geocodeLocation.mockResolvedValue(null);

            const { req, res } = mockReqRes({ start: 'Nowhere', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(getRoute).not.toHaveBeenCalled();
        });
    });

    // ── Routing failures ──────────────────────────────────────────────────────

    describe('routing failures', () => {
        it('returns 400 when no route is found', async () => {
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(MOCK_START_LOCATION)
                .mockResolvedValueOnce(MOCK_END_LOCATION);
            getRoute.mockResolvedValueOnce(null);

            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'No route found' });
        });
    });

    // ── Happy path ────────────────────────────────────────────────────────────

    describe('successful trip', () => {
        beforeEach(() => {
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(MOCK_START_LOCATION)
                .mockResolvedValueOnce(MOCK_END_LOCATION);
            getRoute.mockResolvedValueOnce(MOCK_ROUTE);
            getIncidents.mockResolvedValue(MOCK_INCIDENTS);
        });

        it('responds with correctly shaped trip data', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.json).toHaveBeenCalledWith({
                start: { lat: MOCK_START_LOCATION.lat, lon: MOCK_START_LOCATION.lon },
                stops: [],
                end:   { lat: MOCK_END_LOCATION.lat,   lon: MOCK_END_LOCATION.lon   },
                route: {
                    distance:      MOCK_ROUTE.distance,
                    duration:      MOCK_ROUTE.duration,
                    geometry:      MOCK_ROUTE.geometry,
                   
                },
                // points the browser fetches weather for
                weatherPoints: MOCK_ROUTE.weatherPoints,
                incidents: MOCK_INCIDENTS,
            });
            expect(getIncidents).toHaveBeenCalledWith(MOCK_ROUTE.geometry);
        });

        it('still answers when incidents could not be loaded', async () => {
            getIncidents.mockResolvedValue(null);
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);
            expect(res.status).not.toHaveBeenCalled();
            expect(res.json.mock.calls[0][0].incidents).toBeNull();
        });

        it('saves a signed-in trip, but not a replay', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip({ ...req, user: { id: 'u1' } }, res);
            expect(mockSave).toHaveBeenCalledTimes(1);

            mockSave.mockClear();
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(MOCK_START_LOCATION)
                .mockResolvedValueOnce(MOCK_END_LOCATION);
            getRoute.mockResolvedValueOnce(MOCK_ROUTE);
            const replay = mockReqRes({ start: 'New York', end: 'Los Angeles', save: false });
            await getTrip({ ...replay.req, user: { id: 'u1' } }, replay.res);
            expect(mockSave).not.toHaveBeenCalled();
        });

        it('does not save a trip for an account deleted while its token is still valid', async () => {
            userExists.mockResolvedValue(null);
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip({ ...req, user: { id: 'gone' } }, res);

            expect(mockSave).not.toHaveBeenCalled();
            expect(res.json.mock.calls[0][0].route).toBeDefined();
        });

        it('still answers when the account check fails', async () => {
            userExists.mockRejectedValue(new Error('db down'));
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip({ ...req, user: { id: 'u1' } }, res);

            expect(res.status).not.toHaveBeenCalled();
            expect(res.json.mock.calls[0][0].route).toBeDefined();
        });

        it("saves the geocoder's place names", async () => {
            geocodingService.geocodeLocation.mockReset()
                .mockResolvedValueOnce({ ...MOCK_START_LOCATION, name: 'Denver, Colorado' })
                .mockResolvedValueOnce(MOCK_END_LOCATION);
            const { req, res } = mockReqRes({ start: 'denver', end: ' omaha ' });
            await getTrip({ ...req, user: { id: 'u1' } }, res);

            const saved = mockSave.mock.contexts[0];
            expect(saved.start.location).toBe('Denver, Colorado');
            expect(saved.end.location).toBe('omaha'); // no name from the geocoder: keep the input
        });

        it('still answers when saving the trip fails', async () => {
            mockSave.mockRejectedValueOnce(new Error('buffering timed out'));
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip({ ...req, user: { id: 'u1' } }, res);

            expect(res.status).not.toHaveBeenCalled();
            expect(res.json.mock.calls[0][0].route.geometry).toEqual(MOCK_ROUTE.geometry);
        });

        it('returns the sampled points for the browser to fetch weather for', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.json.mock.calls[0][0].weatherPoints).toEqual(MOCK_ROUTE.weatherPoints);
        });

        it('does not call res.status on success', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).not.toHaveBeenCalled();
        });

        it('calls geocodeLocation with the provided start and end strings', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(geocodingService.geocodeLocation).toHaveBeenCalledWith('New York');
            expect(geocodingService.geocodeLocation).toHaveBeenCalledWith('Los Angeles');
        });

        it('calls getRoute with the resolved coordinate objects', async () => {
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(getRoute).toHaveBeenCalledWith([MOCK_START_LOCATION, MOCK_END_LOCATION]);
        });

        it('routes through stops in order and saves them', async () => {
            const stopA = { lat: 41, lon: -90, name: 'Chicago, Illinois' };
            const stopB = { lat: 39, lon: -105 };
            geocodingService.geocodeLocation.mockResolvedValueOnce(stopA).mockResolvedValueOnce(stopB);
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles', stops: ['chicago', ' ', ' denver '] });
            await getTrip({ ...req, user: { id: 'u1' } }, res);

            expect(geocodingService.geocodeLocation).toHaveBeenCalledTimes(4); // blank stop skipped
            expect(getRoute).toHaveBeenCalledWith([MOCK_START_LOCATION, stopA, stopB, MOCK_END_LOCATION]);
            expect(res.json.mock.calls[0][0].stops).toEqual([{ lat: 41, lon: -90 }, { lat: 39, lon: -105 }]);
            expect(mockSave.mock.contexts[0].stops.map((s) => s.location)).toEqual(['Chicago, Illinois', 'denver']);
        });

        it('returns 400 when a stop cannot be geocoded', async () => {
            getRoute.mockReset(); // drop the beforeEach route, it is never requested here
            geocodingService.geocodeLocation.mockResolvedValueOnce(null);
            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles', stops: ['nowhere'] });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Invalid stop location' });
            expect(getRoute).not.toHaveBeenCalled();
        });
    });

    describe('stop validation', () => {
        it.each([['not an array', 'Chicago'], ['too many', Array(9).fill('Chicago')], ['non-string', [42]]])(
            'returns 400 when stops is %s', async (_, stops) => {
                const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles', stops });
                await getTrip(req, res);

                expect(res.status).toHaveBeenCalledWith(400);
                expect(res.json).toHaveBeenCalledWith({ error: 'Invalid stop location' });
                expect(geocodingService.geocodeLocation).not.toHaveBeenCalled();
            });
    });

    describe('replaying saved places', () => {
        it('routes saved places by their coordinates without geocoding them', async () => {
            getRoute.mockResolvedValueOnce(MOCK_ROUTE);
            const start = { location: 'Denver, Colorado', lat: 39.74, lon: -104.99, _id: 'x' };
            const stop = { location: 'Moab, Utah', lat: 38.57, lon: -109.55 };
            const end = { location: 'Salt Lake City, Utah', lat: 40.76, lon: -111.89 };
            const { req, res } = mockReqRes({ start, end, stops: [stop], save: false });
            await getTrip(req, res);

            expect(geocodingService.geocodeLocation).not.toHaveBeenCalled();
            expect(getRoute).toHaveBeenCalledWith([
                { lat: 39.74, lon: -104.99, name: 'Denver, Colorado' },
                { lat: 38.57, lon: -109.55, name: 'Moab, Utah' },
                { lat: 40.76, lon: -111.89, name: 'Salt Lake City, Utah' },
            ]);
            expect(res.status).not.toHaveBeenCalled();
        });

        it.each([
            ['no coordinates', { location: 'Denver' }],
            ['a latitude off the globe', { location: 'Denver', lat: 91, lon: 0 }],
            ['coordinates as strings', { location: 'Denver', lat: '39', lon: '-105' }],
            ['a name too long', { location: 'x'.repeat(201), lat: 39, lon: -105 }],
        ])('returns 400 for a saved place with %s', async (_, start) => {
            const { req, res } = mockReqRes({ start, end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(getRoute).not.toHaveBeenCalled();
        });
    });

    // ── Unexpected errors ─────────────────────────────────────────────────────

    describe('unexpected errors', () => {
        it('returns 500 when geocodingService throws', async () => {
            geocodingService.geocodeLocation.mockRejectedValueOnce(new Error('Service unavailable'));

            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: 'Failed to process trip' });
        });

        it('returns 500 when getRoute throws', async () => {
            geocodingService.geocodeLocation
                .mockResolvedValueOnce(MOCK_START_LOCATION)
                .mockResolvedValueOnce(MOCK_END_LOCATION);
            getRoute.mockRejectedValueOnce(new Error('OSRM timeout'));

            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: 'Failed to process trip' });
        });

        it('returns 503 when an upstream API rate-limits us', async () => {
            geocodingService.geocodeLocation.mockRejectedValueOnce(
                Object.assign(new Error('Request failed with status code 429'), { response: { status: 429 } })
            );

            const { req, res } = mockReqRes({ start: 'New York', end: 'Los Angeles' });
            await getTrip(req, res);

            expect(res.status).toHaveBeenCalledWith(503);
        });
    });
});