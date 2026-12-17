/// Files you download in the in-app browser (WebScreen.onDownload). Android's
/// WebView saves nothing by itself: it only reports the address as a page to
/// open. So the page gets [downloadHook], which keeps each file a script makes
/// (`URL.createObjectURL`) with the name its link gives; when a download's
/// address shows up, [grabScript] reads it inside the page (with the page's
/// login) and hands it to the app over the [downloadChannel].
library;

import 'dart:convert';
import 'dart:typed_data';

const downloadChannel = 'KsiegowoscPobrane';

/// Run on each page: remembers blobs and the names their links carry.
const downloadHook = '''
(() => {
  if (window.__ksDl) return;
  const blobs = new Map(), names = new Map();
  window.__ksDl = { blobs, names };
  const make = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    const u = make.call(URL, o);
    if (o instanceof Blob) blobs.set(u, o);
    return u;
  };
  const keep = (a) => { if (a && a.href && a.download) names.set(a.href, a.download); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { keep(this); return click.call(this); };
  document.addEventListener('click', (e) => keep(e.target.closest && e.target.closest('a[download]')), true);
})()''';

/// Reads [url] in the page and posts { name, data } (base64) or { error }.
String grabScript(String url) =>
    '''
(async () => {
  const url = ${jsonEncode(url)}, dl = window.__ksDl || { blobs: new Map(), names: new Map() };
  const say = (m) => $downloadChannel.postMessage(JSON.stringify(m));
  try {
    const b = dl.blobs.get(url) || await (await fetch(url, { credentials: 'include' })).blob();
    const r = new FileReader();
    r.onload = () => say({ name: dl.names.get(url) || '', data: String(r.result).split(',')[1] || '' });
    r.readAsDataURL(b);
  } catch (e) { say({ error: String(e) }); }
})()''';

/// A page address that is a file to save: a blob or data one, or a PDF or
/// XML by its path.
bool isDownload(String url) {
  final u = Uri.tryParse(url);
  if (u == null) return false;
  if (u.scheme == 'blob' || u.scheme == 'data') return true;
  return RegExp(r'\.(pdf|xml)$', caseSensitive: false).hasMatch(u.path);
}

/// What [grabScript] posted: the file's name and bytes, or why not.
sealed class Grabbed {
  const new();

  factory parse(String message) {
    try {
      final m = jsonDecode(message) as Map<String, Object?>;
      if (m['error'] case final e?) return GrabFailed('$e');
      final bytes = base64Decode('${m['data']}');
      if (bytes.isEmpty) return const GrabFailed('pusty plik');
      return GrabbedFile('${m['name'] ?? ''}', bytes);
    } on Object catch (e) {
      return GrabFailed('$e');
    }
  }
}

class GrabbedFile extends Grabbed {
  const new(this.name, this.bytes);

  final String name;
  final Uint8List bytes;
}

class GrabFailed extends Grabbed {
  const new(this.why);

  final String why;
}

/// The name to keep: [prefix] first (unless the name has it already), then
/// the site's name or the time, and .pdf or .xml by what the file holds.
String keptName(String prefix, String name, Uint8List bytes, DateTime now) {
  final head = ascii.decode(bytes.take(5).toList(), allowInvalid: true);
  final ext = head.startsWith('%PDF')
      ? '.pdf'
      : (head.startsWith('<') ? '.xml' : '');
  var base = name.replaceAll(RegExp(r'[/\\]'), '_').trim();
  if (base.isEmpty) {
    base = now.toIso8601String().substring(0, 19).replaceAll(':', '-');
  }
  if (!base.toLowerCase().startsWith(prefix.toLowerCase())) {
    base = '$prefix $base';
  }
  if (ext.isNotEmpty && !base.toLowerCase().endsWith(ext)) base += ext;
  return base;
}
