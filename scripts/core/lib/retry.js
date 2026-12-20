/**
 * 通用重试工具:统一替代散落在各处的三套手写重试逻辑
 */

const { Logger } = require('./utils');

/**
 * 带重试的异步执行
 * @param {Function} fn - 异步函数
 * @param {Object} options - { maxRetries: 3, retryDelay: 2000, name: string }
 */
async function withRetry(fn, options = {}) {
  const { maxRetries = 3, retryDelay = 2000, name = 'operation' } = options;
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      const isProtocolError = /Protocol error|Target closed|Session closed/.test(error.message);
      if (attempt < maxRetries) {
        const delay = isProtocolError ? retryDelay * 2 : retryDelay;
        Logger.warn(`[${name}] 第 ${attempt}/${maxRetries} 次失败: ${error.message},${delay}ms 后重试`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw new Error(`[${name}] 已重试 ${maxRetries} 次,最后错误: ${lastError.message}`);
}

module.exports = { withRetry };
