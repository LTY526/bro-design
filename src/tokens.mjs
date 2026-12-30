import fs from 'node:fs';
import path from 'node:path';

/**
 * Parses JSON text while rejecting duplicate keys at any object nesting level.
 */
export function parseJsonStrict(raw, sourceLabel = 'tokens.json') {
  let index = 0;
  const len = raw.length;

  function skipWs() {
    while (index < len) {
      const ch = raw.charCodeAt(index);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
        index++;
      } else {
        break;
      }
    }
  }

  function parseString() {
    const start = index;
    if (raw[index] !== '"') {
      throw new SyntaxError(`${sourceLabel}: expected '"' at offset ${index}`);
    }
    index++;
    while (index < len) {
      const ch = raw[index];
      if (ch === '\\') {
        index += 2;
        continue;
      }
      if (ch === '"') {
        index++;
        return JSON.parse(raw.slice(start, index));
      }
      index++;
    }
    throw new SyntaxError(`${sourceLabel}: unterminated string at offset ${start}`);
  }

  function parseValue(keyPath) {
    skipWs();
    if (index >= len) {
      throw new SyntaxError(`${sourceLabel}: unexpected end of JSON at ${keyPath}`);
    }
    const ch = raw[index];
    if (ch === '{') return parseObject(keyPath);
    if (ch === '[') return parseArray(keyPath);
    if (ch === '"') return parseString();
    if (ch === 't' && raw.startsWith('true', index)) {
      index += 4;
      return true;
    }
    if (ch === 'f' && raw.startsWith('false', index)) {
      index += 5;
      return false;
    }
    if (ch === 'n' && raw.startsWith('null', index)) {
      index += 4;
      return null;
    }
    const numMatch = raw.slice(index).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (numMatch) {
      index += numMatch[0].length;
      return Number(numMatch[0]);
    }
    throw new SyntaxError(`${sourceLabel}: unexpected token '${ch}' at offset ${index} (${keyPath})`);
  }

  function parseArray(keyPath) {
    index++; // '['
    const arr = [];
    skipWs();
    if (raw[index] === ']') {
      index++;
      return arr;
    }
    let i = 0;
    while (true) {
      arr.push(parseValue(`${keyPath}[${i}]`));
      i++;
      skipWs();
      if (raw[index] === ',') {
        index++;
        continue;
      }
      if (raw[index] === ']') {
        index++;
        return arr;
      }
      throw new SyntaxError(`${sourceLabel}: expected ',' or ']' at offset ${index} (${keyPath})`);
    }
  }

  function parseObject(keyPath) {
    index++; // '{'
    const obj = {};
    const seen = new Set();
    skipWs();
    if (raw[index] === '}') {
      index++;
      return obj;
    }
    while (true) {
      skipWs();
      const key = parseString();
      const childPath = keyPath ? `${keyPath}.${key}` : key;
      if (seen.has(key)) {
        throw new Error(`${sourceLabel}: duplicate key '${childPath}'`);
      }
      seen.add(key);
      skipWs();
      if (raw[index] !== ':') {
        throw new SyntaxError(`${sourceLabel}: expected ':' after '${childPath}' at offset ${index}`);
      }
      index++;
      obj[key] = parseValue(childPath);
      skipWs();
      if (raw[index] === ',') {
        index++;
        continue;
      }
      if (raw[index] === '}') {
        index++;
        return obj;
      }
      throw new SyntaxError(`${sourceLabel}: expected ',' or '}' at offset ${index} (${childPath})`);
    }
  }

  const parsed = parseValue('');
  skipWs();
  if (index !== len) {
    throw new SyntaxError(`${sourceLabel}: trailing characters at offset ${index}`);
  }
  return parsed;
}

function resolveSchemaRef(rootSchema, ref) {
  if (!ref.startsWith('#/')) {
    throw new Error(`Unsupported schema $ref: ${ref}`);
  }
  const parts = ref.slice(2).split('/');
  let current = rootSchema;
  for (const part of parts) {
    if (current == null || typeof current !== 'object' || !(part in current)) {
      throw new Error(`Unresolved schema $ref: ${ref}`);
    }
    current = current[part];
  }
  return current;
}

function validateAgainstSchema(value, schemaNode, rootSchema, dataPath, errors) {
  if (!schemaNode || typeof schemaNode !== 'object') return;
  if (schemaNode.$ref) {
    validateAgainstSchema(value, resolveSchemaRef(rootSchema, schemaNode.$ref), rootSchema, dataPath, errors);
    return;
  }

  if (schemaNode.oneOf) {
    let matches = 0;
    const branchErrors = [];
    for (const sub of schemaNode.oneOf) {
      const subErrors = [];
      validateAgainstSchema(value, sub, rootSchema, dataPath, subErrors);
      if (subErrors.length === 0) {
        matches++;
      } else {
        branchErrors.push(subErrors[0]);
      }
    }
    if (matches !== 1) {
      errors.push(`${dataPath}: expected value to match exactly one schema branch (${branchErrors.join('; ')})`);
    }
    return;
  }

  if ('const' in schemaNode && value !== schemaNode.const) {
    errors.push(`${dataPath}: expected constant ${JSON.stringify(schemaNode.const)}, got ${JSON.stringify(value)}`);
    return;
  }

  if (schemaNode.enum && !schemaNode.enum.includes(value)) {
    errors.push(`${dataPath}: value ${JSON.stringify(value)} not in enum [${schemaNode.enum.join(', ')}]`);
    return;
  }

  if (schemaNode.type) {
    const actualType = Array.isArray(value)
      ? 'array'
      : value === null
        ? 'null'
        : typeof value;
    if (schemaNode.type !== actualType) {
      errors.push(`${dataPath}: expected ${schemaNode.type}, got ${actualType}`);
      return;
    }
  }

  if (typeof value === 'string') {
    if (typeof schemaNode.minLength === 'number' && value.length < schemaNode.minLength) {
      errors.push(`${dataPath}: string shorter than minLength ${schemaNode.minLength}`);
    }
    if (typeof schemaNode.pattern === 'string') {
      const re = new RegExp(schemaNode.pattern);
      if (!re.test(value)) {
        errors.push(`${dataPath}: string ${JSON.stringify(value)} does not match pattern ${schemaNode.pattern}`);
      }
    }
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      errors.push(`${dataPath}: number must be finite`);
    }
    if (typeof schemaNode.minimum === 'number' && value < schemaNode.minimum) {
      errors.push(`${dataPath}: ${value} is less than minimum ${schemaNode.minimum}`);
    }
    if (typeof schemaNode.exclusiveMinimum === 'number' && value <= schemaNode.exclusiveMinimum) {
      errors.push(`${dataPath}: ${value} must be > ${schemaNode.exclusiveMinimum}`);
    }
    if (typeof schemaNode.maximum === 'number' && value > schemaNode.maximum) {
      errors.push(`${dataPath}: ${value} exceeds maximum ${schemaNode.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schemaNode.minItems === 'number' && value.length < schemaNode.minItems) {
      errors.push(`${dataPath}: array has ${value.length} items, minimum is ${schemaNode.minItems}`);
    }
    if (schemaNode.items) {
      value.forEach((item, idx) => {
        validateAgainstSchema(item, schemaNode.items, rootSchema, `${dataPath}[${idx}]`, errors);
      });
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (typeof schemaNode.minProperties === 'number' && keys.length < schemaNode.minProperties) {
      errors.push(`${dataPath}: object has ${keys.length} properties, minimum is ${schemaNode.minProperties}`);
    }
    if (Array.isArray(schemaNode.required)) {
      for (const req of schemaNode.required) {
        if (!(req in value)) {
          errors.push(`${dataPath}: missing required property '${req}'`);
        }
      }
    }
    const props = schemaNode.properties ?? {};
    for (const key of keys) {
      const childPath = dataPath ? `${dataPath}.${key}` : key;
      if (key in props) {
        validateAgainstSchema(value[key], props[key], rootSchema, childPath, errors);
      } else if (schemaNode.additionalProperties === false) {
        errors.push(`${childPath}: unexpected additional property`);
      } else if (schemaNode.additionalProperties && typeof schemaNode.additionalProperties === 'object') {
        validateAgainstSchema(value[key], schemaNode.additionalProperties, rootSchema, childPath, errors);
      }
    }
  }
}

export function resolveCoreColorRef(tokens, ref, contextPath = '') {
  if (typeof ref !== 'string') {
    throw new Error(`${contextPath}: expected core color reference string, got ${typeof ref}`);
  }
  if (/^#[0-9a-fA-F]{3,8}$/.test(ref)) {
    throw new Error(`${contextPath}: raw hex color ${JSON.stringify(ref)} is forbidden outside color.core`);
  }
  const match = ref.match(/^color\.core\.([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)$/);
  if (!match) {
    throw new Error(`${contextPath}: invalid core color reference ${JSON.stringify(ref)}`);
  }
  const [, family, step] = match;
  const hex = tokens?.color?.core?.[family]?.[step];
  if (typeof hex !== 'string' || !/^#[0-9A-F]{6}$/.test(hex)) {
    throw new Error(`${contextPath}: unresolved core color reference ${JSON.stringify(ref)}`);
  }
  return hex;
}

export function resolveNamedRef(tokens, ref, expectedRoot, contextPath = '') {
  if (typeof ref !== 'string') {
    throw new Error(`${contextPath}: expected '${expectedRoot}.*' reference string`);
  }
  const prefix = `${expectedRoot}.`;
  if (!ref.startsWith(prefix)) {
    throw new Error(`${contextPath}: expected '${prefix}*' reference, got ${JSON.stringify(ref)}`);
  }
  const key = ref.slice(prefix.length);
  const bucket = tokens?.[expectedRoot];
  if (!bucket || typeof bucket !== 'object' || !(key in bucket)) {
    throw new Error(`${contextPath}: unresolved reference ${JSON.stringify(ref)}`);
  }
  return { key, value: bucket[key] };
}

export function validateTokens(tokens, schema) {
  const errors = [];
  validateAgainstSchema(tokens, schema, schema, 'tokens', errors);

  if (errors.length === 0) {
    // Semantic referential integrity checks (ensures no dangling refs or raw hex leaks)
    const checkAdaptive = (node, nodePath) => {
      for (const mode of ['light', 'dark']) {
        try {
          resolveCoreColorRef(tokens, node[mode], `${nodePath}.${mode}`);
        } catch (err) {
          errors.push(err.message);
        }
      }
    };

    const semantic = tokens.color.semantic;
    for (const key of [
      'statusPositive',
      'statusWarning',
      'statusNegative',
      'statusNeutral',
      'onNegative',
      'heroNegative',
      'chartReserved',
    ]) {
      checkAdaptive(semantic[key], `color.semantic.${key}`);
    }

    semantic.chartSeries.forEach((entry, idx) => {
      if (!entry.presetAccent) {
        checkAdaptive(entry, `color.semantic.chartSeries[${idx}]`);
      }
    });

    for (const [k, ref] of Object.entries(semantic.surface)) {
      try {
        resolveNamedRef(tokens, ref, 'opacity', `color.semantic.surface.${k}`);
      } catch (err) {
        errors.push(err.message);
      }
    }

    for (const [presetName, preset] of Object.entries(tokens.presets)) {
      for (const mode of ['light', 'dark']) {
        for (const [slot, ref] of Object.entries(preset[mode])) {
          try {
            resolveCoreColorRef(tokens, ref, `presets.${presetName}.${mode}.${slot}`);
          } catch (err) {
            errors.push(err.message);
          }
        }
      }
    }

    for (const [role, ref] of Object.entries(tokens.radiusRoles)) {
      try {
        resolveNamedRef(tokens, ref, 'radius', `radiusRoles.${role}`);
      } catch (err) {
        errors.push(err.message);
      }
    }

    try {
      resolveNamedRef(tokens, tokens.layout.summaryTileRadius, 'radius', 'layout.summaryTileRadius');
    } catch (err) {
      errors.push(err.message);
    }
  }

  if (errors.length > 0) {
    const err = new Error(`Token validation failed (${errors.length} error(s)):\n- ${errors.join('\n- ')}`);
    err.validationErrors = errors;
    throw err;
  }

  return tokens;
}

export function loadTokens(repoRoot) {
  const tokensPath = path.join(repoRoot, 'tokens.json');
  const schemaPath = path.join(repoRoot, 'tokens.schema.json');
  const rawTokens = fs.readFileSync(tokensPath, 'utf8');
  const rawSchema = fs.readFileSync(schemaPath, 'utf8');
  const tokens = parseJsonStrict(rawTokens, 'tokens.json');
  const schema = parseJsonStrict(rawSchema, 'tokens.schema.json');
  validateTokens(tokens, schema);
  return { tokens, schema };
}
