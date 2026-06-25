'use strict';
/**
 * BTP Destination Service - Connectivity Patterns
 *
 * This module demonstrates how to use SAP BTP Destination Service
 * to connect to external systems (S/4HANA, APIs, on-premise) from CAP.
 *
 * Patterns covered:
 *   1. Basic HTTP destination call
 *   2. S/4HANA OData V4 consumption
 *   3. On-premise via Cloud Connector
 *   4. Principal propagation (user token forwarding)
 */

const cds = require('@sap/cds');

// ─── Pattern 1: Basic HTTP Destination ───────────────────────────────────────
/**
 * Connects to a destination configured in BTP Destination Service.
 * The destination can point to any external REST API.
 */
async function callExternalApiViaDestination(destinationName, path) {
  // CAP automatically resolves BTP Destination Service bindings
  const service = await cds.connect.to(destinationName);
  const response = await service.send({
    method: 'GET',
    path: path,
    headers: { 'Accept': 'application/json' }
  });
  return response;
}

// ─── Pattern 2: S/4HANA OData Consumption ────────────────────────────────────
/**
 * Consumes S/4HANA OData service via BTP Destination.
 * The destination 'S4HANA_SYSTEM' must be configured in BTP cockpit
 * with auth type 'BasicAuthentication' or 'OAuth2SAMLBearerAssertion'.
 */
async function getBusinessPartnersFromS4(filter) {
  const S4 = await cds.connect.to('S4HANA_SYSTEM');

  const { A_BusinessPartner } = S4.entities;

  const partners = await S4.run(
    SELECT.from(A_BusinessPartner)
      .columns('BusinessPartner', 'BusinessPartnerFullName', 'BusinessPartnerType')
      .where(filter || {})
      .limit(20)
  );

  return partners;
}

// ─── Pattern 3: On-Premise via Cloud Connector ───────────────────────────────
/**
 * Connects to an on-premise system via SAP Cloud Connector.
 * The destination must have:
 *   - ProxyType: OnPremise
 *   - Authentication: PrincipalPropagation or BasicAuthentication
 */
async function callOnPremiseSystem(destinationName, endpoint) {
  const onPremService = await cds.connect.to(destinationName);

  try {
    const data = await onPremService.send({
      method: 'GET',
      path: endpoint
    });
    return { success: true, data };
  } catch (err) {
    cds.log('destination').error('On-premise call failed:', err.message);
    throw new cds.error(`Failed to connect to on-premise system: ${err.message}`);
  }
}

// ─── Pattern 4: Principal Propagation (User Token Forwarding) ────────────────
/**
 * Forwards the current user's identity to the backend system.
 * Required when the downstream system needs to know who the real user is.
 * The destination must be configured with 'OAuth2UserTokenExchange'.
 */
async function callWithPrincipalPropagation(req, destinationName, path) {
  // CAP automatically handles token exchange when the destination
  // is configured with OAuth2UserTokenExchange authentication type
  const service = await cds.connect.to(destinationName, {
    // Pass the current request context for token forwarding
    jwt: req.user.token?.value
  });

  return service.send({ method: 'GET', path });
}

// ─── CDS Service Integration ─────────────────────────────────────────────────

module.exports = class DestinationDemoService extends cds.ApplicationService {

  async init() {

    /**
     * Action: fetch business partners from S/4HANA
     */
    this.on('fetchBusinessPartners', async (req) => {
      const { filter } = req.data;
      try {
        return await getBusinessPartnersFromS4(filter);
      } catch (err) {
        req.error(500, `S4HANA call failed: ${err.message}`);
      }
    });

    /**
     * Action: test connectivity to a named destination
     */
    this.on('testDestination', async (req) => {
      const { destinationName } = req.data;
      try {
        await callExternalApiViaDestination(destinationName, '/');
        return { status: 'Connected', destination: destinationName };
      } catch (err) {
        return { status: 'Failed', error: err.message };
      }
    });

    return super.init();
  }
};
