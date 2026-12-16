'use strict';

const tools = require('./tools.js');
const lzma = require('lzma');

const MAPINFOTYPE_FROM_ECOVACS = {
    "ol": "outline",
    "st": "wifiHeatMap",
    "ai": "ai",
    "wa": "workarea"
};

class EcovacsMapImageBase {
    constructor(mapID, mapType, mapTotalWidth, mapTotalHeight, mapPixel) {
        this.mapFloorCanvas = null;
        this.mapFloorContext = null;
        this.mapWallCanvas = null;
        this.mapWallContext = null;
        this.cropBoundaries = {
            minX: null,
            minY: null,
            maxX: null,
            maxY: null
        };
        this.mapID = mapID;
        this.mapType = MAPINFOTYPE_FROM_ECOVACS[mapType];
        this.isLiveMap = false;
        this.mapTotalWidth = mapTotalWidth;
        this.mapTotalHeight = mapTotalHeight;
        this.mapPixel = mapPixel;
        this.transferMapInfo = null;

        (async () => {
            try {
                await this.initCanvas();
            } catch (e) {
                tools.envLogInfo(`[EcovacsMapImageBase] initCanvas failed: ${e.message}`);
            }
        })();
    }

    async initCanvas() {
        // Native raster rendering is intentionally disabled.
    }

    async drawMapPieceToCanvas() {
        // Map rendering is handled by the adapter's SVG renderer.
    }

    async getBase64PNG() {
        return null;
    }
}

class EcovacsLiveMapImage extends EcovacsMapImageBase {
    constructor(mapID, mapType, mapPieceWidth, mapPieceHeight, mapCellWidth, mapCellHeight, mapPixel, mapDataPiecesCrc) {
        super(mapID, mapType, mapPieceWidth * mapCellWidth, mapPieceHeight * mapCellHeight, mapPixel);
        this.mapPieceWidth = mapPieceWidth;
        this.mapPieceHeight = mapPieceHeight;
        this.mapCellWidth = mapCellWidth;
        this.mapCellHeight = mapCellHeight;
        this.mapDataPiecesCrc = mapDataPiecesCrc;
    }

    updateMapDataPiecesCrc(mapDataPiecesCrc) {
        // Is only transferred in onMajorMap
        // TODO: comparison for change has to be done before onMinorMap-Events
        this.mapDataPiecesCrc = mapDataPiecesCrc;
    }

    async updateMapPiece(mapDataPieceIndex, mapDataPiece) {
        if (!tools.isCanvasModuleAvailable()) {
            return;
        }
        this.transferMapInfo = true; //TODO: check for CRC change, interval and maybe only once per onMajorMap-Event or onMapTrace
        const mapPieceStartX = Math.floor(mapDataPieceIndex / this.mapCellWidth) * this.mapPieceWidth;
        const mapPieceStartY = (mapDataPieceIndex % this.mapCellHeight) * this.mapPieceHeight;
        await this.drawMapPieceToCanvas(mapDataPiece, mapPieceStartX, mapPieceStartY, this.mapPieceWidth, this.mapPieceHeight);
    }
}

class EcovacsMapImage extends EcovacsMapImageBase {
    constructor(mapID, mapType, mapTotalWidth, mapTotalHeight, mapPixel, mapTotalCount) {
        super(mapID, mapType, mapTotalWidth, mapTotalHeight, mapPixel);
        this.isLiveMap = false;
        // mapinfo returns the total compressed string in several pieces, stores the string pieces for concatenation
        this.mapDataPieces = new Array(mapTotalCount).fill(false);
        // mapinfo returns the total compressed string in several pieces, stores the CRC value of the concatenated string for comparison
        (async () => {
            try {
                await this.initCanvas();
            } catch (e) {
                tools.envLogInfo(`[EcovacsMapImage] initCanvas failed: ${e.message}`);
            }
        })();
    }

    async updateMapPiece(pieceIndex, pieceStartX, pieceStartY, pieceWidth, pieceHeight, pieceCrc, pieceValue, checkPieceCrc = true) {
        // TODO: currently only validated with one piece (StartX=0 and StartY=0)
        if (!tools.isCanvasModuleAvailable()) {
            return;
        }

        if (checkPieceCrc && (this.mapDataPiecesCrc !== pieceCrc)) { // CRC has changed, so invalidate all pieces and return
            this.mapDataPiecesCrc = pieceCrc;
            this.mapDataPieces.fill(false);
            this.mapDataPieces[pieceIndex] = pieceValue;
            return; // Nothing to process as not all pieces are received yet
        } else {
            if (!this.mapDataPieces.every(Boolean)) { // Not all pieces have been received
                this.mapDataPieces[pieceIndex] = pieceValue;
                if (!this.mapDataPieces.every(Boolean)) { // If still not all pieces have been received return
                    return; // Nothing to process as not all pieces are received yet
                } else { // Last piece received
                    this.transferMapInfo = true;
                }
            } else { // All pieces have been received already, so only transfer once per new onMapInfo series
                if (pieceIndex === 0) {
                    this.transferMapInfo = true;
                }
            }
        }
        await this.drawMapPieceToCanvas(this.mapDataPieces.join(''), pieceStartX, pieceStartY, pieceWidth, pieceHeight);
    }
}

// converts the compressed data retrieved from ecovacs API into int array containing the map pixels
// thanks to https://gitlab.com/michael.becker/vacuumclean/-/blob/master/deebot/deebot-core/README.md#map-details
function detectMapCompression(buffer) {
    if (
        buffer.length >= 4 &&
        buffer.readUInt32LE(0) === 0xFD2FB528
    ) {
        return 'zstd';
    }
    return 'legacy';
}

async function mapPieceToIntArray(pieceValue, diagnostic) {
    const fixArray = new Int8Array([0, 0, 0, 0]);
    let buff = Buffer.from(pieceValue, 'base64');
    const compression = detectMapCompression(buff);

    if (diagnostic) {
        diagnostic.compression = compression;
    }

    if (compression === 'zstd') {
        const zlib = require('node:zlib');

        if (typeof zlib.zstdDecompressSync !== 'function') {
            if (diagnostic) {
                diagnostic.compression = 'zstd-unavailable';
            }
            throw new Error('ZSTD decompression unavailable');
        }

        return zlib.zstdDecompressSync(buff, {
            maxOutputLength: 32 * 1024 * 1024
        });
    }

    let int8Array = new Int8Array(buff.buffer, buff.byteOffset, buff.length);
    //fix 9 byte header to 13 bytes for lzma decompression
    let correctedArray = [...int8Array.slice(0, 9), ...fixArray, ...int8Array.slice(9)];
    //decompress
    return lzma.decompress(correctedArray);
}

module.exports.EcovacsLiveMapImage = EcovacsLiveMapImage;
module.exports.EcovacsMapImage = EcovacsMapImage;
module.exports.mapPieceToIntArray = mapPieceToIntArray;


/**
 * Decode version 1 map geometry without modifying map state.
 * Keep area identifiers and original robot coordinates.
 */
async function decodeV2MapGeometry(encoded, diagnostic = {}) {
    diagnostic.geometry = 'invalid-input';
    diagnostic.outlines = 0;
    diagnostic.rooms = 0;
    diagnostic.invalidEntries = 0;
    diagnostic.unknownLayers = 0;

    if (typeof encoded !== 'string' || !encoded.trim()) {
        return null;
    }

    let layers;

    try {
        diagnostic.geometry = 'decompression-failed';
        const raw = await mapPieceToIntArray(encoded, diagnostic);

        diagnostic.geometry = 'json-parse-failed';
        layers = JSON.parse(
            Buffer.isBuffer(raw) ? raw.toString('utf8') : raw
        );
    } catch (error) {
        return null;
    }

    diagnostic.geometry = 'invalid-layers';

    if (!Array.isArray(layers)) {
        return null;
    }

    const result = {
        outlines: [],
        rooms: [],
        blockLines: []
    };

    const coordinate = text => {
        if (
            typeof text !== 'string' ||
            !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim())
        ) {
            return null;
        }

        const number = Number(text);
        return Number.isFinite(number) ? number : null;
    };

    for (const layer of layers) {
        if (!Array.isArray(layer) || layer.length === 0) {
            diagnostic.invalidEntries++;
            continue;
        }

        const type = String(layer[0]);

        if (!['1', '2', '6'].includes(type)) {
            diagnostic.unknownLayers++;
            continue;
        }

        for (const entry of layer.slice(1)) {
            if (entry === '') continue;

            if (typeof entry !== 'string') {
                diagnostic.invalidEntries++;
                continue;
            }

            const fields = entry.split(';');

            while (
                fields.length &&
                fields[fields.length - 1] === ''
            ) {
                fields.pop();
            }

            const id = fields.shift();

            if (!id || !id.trim()) {
                diagnostic.invalidEntries++;
                continue;
            }

            const points = [];
            let invalid = false;

            for (const field of fields) {
                const parts = field.split(',');

                if (
                    (type === '1' &&
                        ![2, 3].includes(parts.length)) ||
                    (type !== '1' && parts.length !== 2)
                ) {
                    invalid = true;
                    break;
                }

                const x = coordinate(parts[0]);
                const y = coordinate(parts[1]);

                if (x === null || y === null) {
                    invalid = true;
                    break;
                }

                points.push(type === '1'
                    ? {
                        x,
                        y,
                        connected: parts[2]?.trim() !== '3-1-0'
                    }
                    : { x, y }
                );
            }

            const minimum = type === '1' ? 2 : 3;

            const distinct = new Set(
                points.map(point => point.x + ',' + point.y)
            );

            if (invalid || distinct.size < minimum) {
                diagnostic.invalidEntries++;
                continue;
            }

            const geometry = { id, points };

            if (type === '1') {
                result.outlines.push(geometry);
            } else if (type === '2') {
                result.rooms.push(geometry);
            } else {
                result.blockLines.push(geometry);
            }
        }
    }

    diagnostic.outlines = result.outlines.length;
    diagnostic.rooms = result.rooms.length;

    // Do not publish incomplete or malformed known layers.
    if (diagnostic.invalidEntries > 0) {
        diagnostic.geometry = 'invalid-entries';
        return null;
    }

    if (
        result.outlines.length === 0 &&
        result.rooms.length === 0
    ) {
        diagnostic.geometry = 'no-geometry';
        return null;
    }

    diagnostic.geometry = 'accepted';

    return result;
}

module.exports.decodeV2MapGeometry = decodeV2MapGeometry;
