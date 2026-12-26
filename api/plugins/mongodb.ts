import mongodb from '@fastify/mongodb';
import fp from 'fastify-plugin';

export default fp(
  async (fastify) => {
    await fastify.register(mongodb, {
      forceClose: true,
      url: fastify.config.MA_DB_CONNECTION_STRING,
      database: fastify.config.MA_DB_NAME,
    });

    // `mongo.db` is typed as possibly undefined, but registering with a URL and
    // database name awaits the connection and throws if it fails, so the server
    // never starts without it. Narrowing once here keeps every handler from
    // guarding against a state that cannot happen.
    fastify.decorate('db', fastify.mongo.db!);
  },
  { name: 'mongodb', dependencies: ['env'] }
);
