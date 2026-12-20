/**
 * 通用工具库:日志 / 时间 / 校验 / 文本处理
 */

const fs = require('fs');
const path = require('path');
const { TimezoneUtils } = require('./timezone');
const config = require('./config');

/**
 * 日志:控制台 + 按日期落盘 logs/YYYY-MM-DD.log
 */
class Logger {
  static getLogFilePath(date = new Date()) {
    if (!fs.existsSync(config.logsDir)) {
      fs.mkdirSync(config.logsDir, { recursive: true });
    }
    return path.join(config.logsDir, `${date.toISOString().split('T')[0]}.log`);
  }

  static writeToFile(logEntry) {
    try {
      fs.appendFileSync(this.getLogFilePath(), logEntry + '\n', 'utf8');
    } catch (error) {
      console.error('写入日志文件失败:', error.message);
    }
  }

  static cleanupOldLogs(daysToKeep = 30) {
    try {
      if (!fs.existsSync(config.logsDir)) return;
      const cutoff = Date.now() - daysToKeep * 24 * 3600 * 1000;
      for (const file of fs.readdirSync(config.logsDir)) {
        if (!file.endsWith('.log')) continue;
        const filePath = path.join(config.logsDir, file);
        if (fs.statSync(filePath).mtimeMs < cutoff) {
          fs.unlinkSync(filePath);
          console.log(`已删除过期日志文件: ${file}`);
        }
      }
    } catch (error) {
      console.error('清理日志文件失败:', error.message);
    }
  }

  static log(level, message, metadata = {}) {
    if (level === 'DEBUG' && config.logLevel !== 'DEBUG') return;
    const metadataStr = Object.keys(metadata).length > 0 ? ` ${JSON.stringify(metadata)}` : '';
    const entry = `[${TimezoneUtils.getTimestamp()}] [${level}] ${message}${metadataStr}`;

    if (level === 'ERROR') console.error(entry);
    else if (level === 'WARN') console.warn(entry);
    else console.log(entry);

    this.writeToFile(entry);
  }

  static info(message, metadata) { this.log('INFO', message, metadata); }
  static warn(message, metadata) { this.log('WARN', message, metadata); }
  static error(message, metadata) { this.log('ERROR', message, metadata); }
  static debug(message, metadata) { this.log('DEBUG', message, metadata); }
}

class ValidationUtils {
  static isEmptyOrWhitespace(input) {
    return !input || typeof input !== 'string' || input.trim().length === 0;
  }

  static isValidNonEmptyString(input) {
    return !this.isEmptyOrWhitespace(input);
  }

  static isEmptyOrInvalidArray(input) {
    return !Array.isArray(input) || input.length === 0;
  }

  static isValidUrlFormat(url) {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  }
}

class DataFormatter {
  static truncateTextToLength(text, maxLength, suffix = '...') {
    if (!text || typeof text !== 'string') return '';
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength - suffix.length) + suffix;
  }

  static sanitizeTextForHtml(text) {
    if (!text || typeof text !== 'string') return '';
    return text.replace(/[<>"'&]/g, (c) => ({
      '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '&': '&amp;',
    }[c]));
  }
}

module.exports = {
  Logger,
  ValidationUtils,
  DataFormatter,
};
