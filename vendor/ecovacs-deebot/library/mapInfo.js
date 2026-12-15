'use strict';



/**
* Dictionary of the spot area types
* @see i18n.js for translation dictionary
**/
const SPOTAREA_SUBTYPES = {
    '0': 'Default  (A, B, C...)',
    '1': 'Living room',
    '2': 'Dining room',
    '3': 'Bedroom',
    '4': 'Study',
    '5': 'Kitchen',
    '6': 'Bathroom',
    '7': 'Laundry',
    '8': 'Lounge',
    '9': 'Storeroom',
    '10': 'Kids room',
    '11': 'Sunroom',
    '12': 'Corridor',
    '13': 'Balcony',
    '14': 'Gym'
};

class EcovacsMap {
    constructor(mapID, mapIndex, mapName, mapStatus, mapIsCurrentMap = 1, mapIsBuilt = 1) {
        this.mapID = mapID;
        this.mapIndex = mapIndex;
        this.mapName = mapName;
        this.mapStatus = mapStatus;
        this.mapIsCurrentMap = Number(mapIsCurrentMap) === 1;
        this.mapIsBuilt = Number(mapIsBuilt) === 1;
    }

    toJSON() {
        return {
            mapID: this.mapID,
            mapIndex: this.mapIndex,
            mapName: this.mapName,
            mapStatus: this.mapStatus,
            mapIsCurrentMap: this.mapIsCurrentMap,
            mapIsBuilt: this.mapIsBuilt
        };
    }
}

class EcovacsMapSpotAreas {
    constructor(mapID, mapSetID) {
        this.mapID = mapID;
        this.mapSetID = mapSetID;
        this.mapSpotAreas = [];
    }

    push(mapSpotArea) {
        this.mapSpotAreas.push(mapSpotArea);
    }

    toJSON() {
        return {
            mapID: this.mapID,
            mapSetID: this.mapSetID,
            mapSpotAreas: this.mapSpotAreas
        };
    }
}

class EcovacsMapSpotArea {
    constructor(mapSpotAreaID, metadata) {
        this.mapSpotAreaID = mapSpotAreaID;

        if (metadata && typeof metadata === 'object') {
            this.metadata = metadata;
        }
    }

    toJSON() {
        return {
            ...this.metadata,
            mapSpotAreaID: this.mapSpotAreaID
        };
    }
}

class EcovacsMapSpotAreaInfo {
    constructor(mapID, mapSpotAreaID, mapSpotAreaConnections, mapSpotAreaBoundaries, mapSubType = '0', customName = '') {
        this.mapID = mapID;
        this.mapSpotAreaID = mapSpotAreaID;
        if (customName !== '') {
            this.mapSpotAreaName = customName;
        } else if ((mapSubType === '0') || !SPOTAREA_SUBTYPES[mapSubType]) {
            // if default naming or ID not found in list of names
            // return character representation (0=A, 1=B, etc.)
            this.mapSpotAreaName = String.fromCharCode(65 + parseInt(mapSpotAreaID));
        } else {
            this.mapSpotAreaName = SPOTAREA_SUBTYPES[mapSubType]; //#LANG#
        }
        this.mapSpotAreaConnections = mapSpotAreaConnections;
        this.mapSpotAreaBoundaries = mapSpotAreaBoundaries;
        this.mapSpotAreaCanvas = null;
        this.mapSpotAreaSubType = mapSubType;
        this.mapSpotAreaSequenceNumber = null;
        this.mapSpotAreaCleanSet = {};
    }

    setSequenceNumber(index) {
        this.mapSpotAreaSequenceNumber = index;
    }

    setCleanSet(cleanSet) {
        const dictionary = require('./950type/dictionary');
        const cleanSetArray = cleanSet.split(',');
        if (cleanSetArray.length === 3) {
            this.mapSpotAreaCleanSet = {
                'cleanCount': Number(cleanSetArray[0]),
                'cleanSpeed': dictionary.CLEAN_SPEED_FROM_ECOVACS[Number(cleanSetArray[1])],
                'waterLevel': Number(cleanSetArray[2])
            };
        }
    }

    toJSON() {
        return {
            mapID: this.mapID,
            mapSpotAreaID: this.mapSpotAreaID,
            mapSpotAreaName: this.mapSpotAreaName,
            mapSpotAreaConnections: this.mapSpotAreaConnections,
            mapSpotAreaBoundaries: this.mapSpotAreaBoundaries,
            mapSpotAreaSubType: this.mapSpotAreaSubType,
            mapSpotAreaSequenceNumber: this.mapSpotAreaSequenceNumber,
            mapSpotAreaCleanSet: this.mapSpotAreaCleanSet
        };
    }
}

class EcovacsMapVirtualBoundaries {
    constructor(mapID) {
        this.mapID = mapID;
        this.mapVirtualWalls = [];
        this.mapNoMopZones = [];
    }

    push(mapVirtualBoundary, mapVirtualBoundaryType = 'vw') {
        if (mapVirtualBoundaryType === 'vw') {
            this.mapVirtualWalls.push(mapVirtualBoundary);
        } else if (mapVirtualBoundaryType === 'mw') {
            this.mapNoMopZones.push(mapVirtualBoundary);
        }
    }

    toJSON() {
        return {
            mapID: this.mapID,
            mapVirtualWalls: this.mapVirtualWalls,
            mapNoMopZones: this.mapNoMopZones
        };
    }
}

class EcovacsMapVirtualBoundary {
    constructor(mapVirtualBoundaryID, mapVirtualBoundaryType) {
        this.mapVirtualBoundaryID = mapVirtualBoundaryID;
        this.mapVirtualBoundaryType = mapVirtualBoundaryType;
    }

    toJSON() {
        return {
            mapVirtualBoundaryID: this.mapVirtualBoundaryID,
            mapVirtualBoundaryType: this.mapVirtualBoundaryType
        };
    }
}

class EcovacsMapVirtualBoundaryInfo {
    constructor(mapID, mapVirtualBoundaryID, mapVirtualBoundaryType, mapVirtualBoundaryCoordinates) {
        this.mapID = mapID;
        this.mapVirtualBoundaryID = mapVirtualBoundaryID;
        this.mapVirtualBoundaryType = mapVirtualBoundaryType;
        this.mapVirtualBoundaryCoordinates = mapVirtualBoundaryCoordinates;
    }

    toJSON() {
        return {
            mapID: this.mapID,
            mapVirtualBoundaryID: this.mapVirtualBoundaryID,
            mapVirtualBoundaryType: this.mapVirtualBoundaryType,
            mapVirtualBoundaryCoordinates: this.mapVirtualBoundaryCoordinates
        };
    }
}

function isValidMapIdentifier(value) {
    return (typeof value === 'string' && value.trim() !== '') ||
        (typeof value === 'number' && Number.isSafeInteger(value));
}

function mapIdentifiersEqual(left, right) {
    return isValidMapIdentifier(left) &&
        isValidMapIdentifier(right) &&
        String(left) === String(right);
}

function getMapObject(mapDataObject, mapID) {
    if (Array.isArray(mapDataObject)) {
        return mapDataObject.find((map) => {
            return map && mapIdentifiersEqual(map.mapID, mapID);
        });
    }
    return null;
}

function getCurrentMapObject(mapDataObject) {
    if (mapDataObject) {
        return mapDataObject.find((map) => {
            return map.mapIsCurrentMap === true;
        });
    }
    return null;
}

function getSpotAreaObject(mapDataObject, mapID, spotAreaID) {
    if (!Array.isArray(mapDataObject)) {
        return null;
    }
    const mapObject = getMapObject(mapDataObject, mapID);
    if (!mapObject || !Array.isArray(mapObject.mapSpotAreas)) {
        return undefined;
    }
    return mapObject.mapSpotAreas.find((spotArea) => {
        return spotArea &&
            mapIdentifiersEqual(spotArea.mapSpotAreaID, spotAreaID);
    });
}

function getVirtualBoundaryObject(mapDataObject, mapID, virtualBoundaryID) {
    if (!Array.isArray(mapDataObject)) {
        return null;
    }
    const mapObject = getMapObject(mapDataObject, mapID);
    if (!mapObject || !Array.isArray(mapObject.mapVirtualBoundaries)) {
        return undefined;
    }
    return mapObject.mapVirtualBoundaries.find((virtualBoundary) => {
        return virtualBoundary &&
            mapIdentifiersEqual(
                virtualBoundary.mapVirtualBoundaryID,
                virtualBoundaryID
            );
    });
}

module.exports.EcovacsMap = EcovacsMap;
module.exports.EcovacsMapSpotArea = EcovacsMapSpotArea;
module.exports.EcovacsMapSpotAreaInfo = EcovacsMapSpotAreaInfo;
module.exports.EcovacsMapSpotAreas = EcovacsMapSpotAreas;
module.exports.EcovacsMapSpotAreas = EcovacsMapSpotAreas;
module.exports.EcovacsMapVirtualBoundaries = EcovacsMapVirtualBoundaries;
module.exports.EcovacsMapVirtualBoundary = EcovacsMapVirtualBoundary;
module.exports.EcovacsMapVirtualBoundaryInfo = EcovacsMapVirtualBoundaryInfo;
module.exports.getCurrentMapObject = getCurrentMapObject;
module.exports.getMapObject = getMapObject;
module.exports.getSpotAreaObject = getSpotAreaObject;
module.exports.getVirtualBoundaryObject = getVirtualBoundaryObject;
module.exports.mapIdentifiersEqual = mapIdentifiersEqual;
