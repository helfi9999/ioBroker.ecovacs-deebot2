'use strict';

const VacBot = require('../950type/vacBot');

/**
 * This class is relevant for 950_v2 type models
 * e.g. Deebot OZMO T80 series (which are all MQTT based models)
 */
class VacBot_950v2type extends VacBot {

    run(command, ...args) {
        // Use V2 room-list requests for T80 and X9 OMNI models.
        if (command.toLowerCase() === 'getspotareas' &&
            ['02qwum', '9eamof', 'k8qkc7', 'ilt3k8', 'lwmdoj'].includes(this.deviceClass)) {
            return super.run('GetMapSet_V2', args[0], 'ar');
        }

        // Try the V2 variant first, unless already explicitly requested.
        if (!command.toLowerCase().endsWith('_v2')) {
            const result = super.run(command + '_V2', ...args);
            if (result !== false) {
                return result;
            }
        }

        // Preserve the original command and its return value.
        return super.run(command, ...args);

    }
}

module.exports = VacBot_950v2type;
