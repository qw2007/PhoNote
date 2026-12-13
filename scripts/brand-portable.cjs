'use strict';

// Only the unpacked ZIP needs this. NSIS uses electron-builder's win.icon.
const fs = require('node:fs');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Data, Resource } = require('resedit');
const { version, author, build } = require('../package.json');

const source = path.join(__dirname, '../node_modules/electron/dist/electron.exe');
const target = path.join(__dirname, '../dist/PhoNote-win32-x64/PhoNote.exe');
const binary = NtExecutable.from(fs.readFileSync(source));
const resources = NtExecutableResource.from(binary);
const { entries } = resources;

const icons = Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', build.win.icon)));
const [group] = Resource.IconGroupEntry.fromEntries(entries);
Resource.IconGroupEntry.replaceIconsForResource(entries, group.id, group.lang, icons.icons.map(item => item.data));

const [info] = Resource.VersionInfo.fromEntries(entries);
const [language] = info.getAllLanguagesForStringValues();
const [major, minor, patch] = version.split('.').map(Number);
info.setFileVersion(major, minor, patch, 0, language.lang);
info.setProductVersion(major, minor, patch, 0, language.lang);
info.setStringValues(language, {
  FileDescription: build.productName,
  ProductName: build.productName,
  CompanyName: author,
  InternalName: build.productName,
  OriginalFilename: path.basename(target),
  LegalCopyright: build.copyright,
});
info.outputToResourceEntries(entries);
resources.outputResource(binary);
fs.writeFileSync(target, Buffer.from(binary.generate()), { flag: 'wx' });
