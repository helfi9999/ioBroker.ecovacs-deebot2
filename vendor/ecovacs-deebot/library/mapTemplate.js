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
async function mapPieceToIntArray(pieceValue) {
    const fixArray = new Int8Array([0, 0, 0, 0]);
    let buff = Buffer.from(pieceValue, 'base64');
    let int8Array = new Int8Array(buff.buffer, buff.byteOffset, buff.length);
    //fix 9 byte header to 13 bytes for lzma decompression
    let correctedArray = [...int8Array.slice(0, 9), ...fixArray, ...int8Array.slice(9)];
    //decompress
    return lzma.decompress(correctedArray);
}

module.exports.EcovacsLiveMapImage = EcovacsLiveMapImage;
module.exports.EcovacsMapImage = EcovacsMapImage;
module.exports.mapPieceToIntArray = mapPieceToIntArray;
