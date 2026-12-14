function isMongoUnavailable(error) {
  return ['MongooseServerSelectionError', 'MongoServerSelectionError', 'MongoNetworkError',
    'MongoNetworkTimeoutError', 'MongoNotConnectedError', 'MongoTopologyClosedError',
    'MongoOperationTimeoutError', 'MongoPoolClearedError', 'MongoWaitQueueTimeoutError'].includes(error.name) ||
    (error.name === 'MongooseError' && /bufferCommands|buffering timed out/.test(error.message));
}

async function openMongo(mongoose, uri, dbName) {
  mongoose.set('bufferCommands', false);
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 2500, connectTimeoutMS: 2500, timeoutMS: 2500 });
}

async function mongoReady(mongoose) {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1000 });
    return true;
  } catch {
    return false;
  }
}

module.exports = { openMongo, mongoReady, isMongoUnavailable };
