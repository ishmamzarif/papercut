// The only non-Blood code in the Mac app: PDFKit, fonts, and opening files from Finder or by drop.
// Everything takes and returns plain numbers and bytes. Text comes back as UTF-8 through `give`.
#import <AppKit/AppKit.h>
#import <CoreText/CoreText.h>
#import <PDFKit/PDFKit.h>
#import <objc/runtime.h>
#include <stddef.h>
#include <stdint.h>
#include <unistd.h>

static NSString *str(const uint8_t *p, size_t n) {
  return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding] ?: @"";
}

// Copies as much as fits and returns the full length, so a caller can ask again with more room.
static uint64_t give(NSString *s, uint8_t *out, size_t cap) {
  NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:YES];
  if (cap) memcpy(out, d.bytes, MIN(cap, d.length));
  return d.length;
}

static PDFDocument *doc(uint64_t h) { return (__bridge PDFDocument *)(void *)(uintptr_t)h; }
static PDFPage *page(uint64_t h, uint64_t i) { return h && i < doc(h).pageCount ? [doc(h) pageAtIndex:i] : nil; }

#pragma mark Documents

uint64_t pm_open(const uint8_t *path, size_t len) {
  @autoreleasepool {
    PDFDocument *d = [[PDFDocument alloc] initWithURL:[NSURL fileURLWithPath:str(path, len)]];
    return d ? (uint64_t)(uintptr_t)CFBridgingRetain(d) : 0;
  }
}

void pm_close(uint64_t h) { if (h) CFRelease((void *)(uintptr_t)h); }
uint32_t pm_locked(uint64_t h) { return h && doc(h).isLocked; }
uint32_t pm_unlock(uint64_t h, const uint8_t *p, size_t n) { @autoreleasepool { return h && [doc(h) unlockWithPassword:str(p, n)]; } }
uint64_t pm_page_count(uint64_t h) { return h ? doc(h).pageCount : 0; }

// x, y, width, height before rotation, then the rotation in degrees.
uint32_t pm_page_box(uint64_t h, uint64_t i, double *out, size_t n) {
  @autoreleasepool {
    PDFPage *p = page(h, i);
    if (!p || n < 5) return 0;
    NSRect b = [p boundsForBox:kPDFDisplayBoxCropBox];
    out[0] = b.origin.x; out[1] = b.origin.y; out[2] = b.size.width; out[3] = b.size.height;
    out[4] = ((p.rotation % 360) + 360) % 360;
    return 1;
  }
}

#pragma mark Drawing

static CGColorRef ink(NSString *hex, CGFloat alpha) {
  unsigned v = 0;
  if (hex.length == 7) [[NSScanner scannerWithString:[hex substringFromIndex:1]] scanHexInt:&v];
  return CGColorCreateSRGB(((v >> 16) & 255) / 255.0, ((v >> 8) & 255) / 255.0, (v & 255) / 255.0, alpha);
}

static double at(NSArray *a, NSUInteger i) { return i < a.count ? [a[i] doubleValue] : 0; }

static void trace(CGContextRef c, NSArray *s) {
  if (s.count < 2) return;
  CGContextMoveToPoint(c, at(s, 0), at(s, 1));
  if (s.count == 2) CGContextAddLineToPoint(c, at(s, 0) + 0.01, at(s, 1));
  for (NSUInteger i = 2; i + 1 < s.count; i += 2) CGContextAddLineToPoint(c, at(s, i), at(s, i + 1));
}

// Draws one note in PDF space, the same way the engine writes it into a saved copy.
static void draw_note(CGContextRef c, NSDictionary *n) {
  NSString *kind = n[@"kind"];
  NSArray *r = n[@"rect"], *quads = n[@"quads"], *strokes = n[@"strokes"];
  double width = [n[@"width"] doubleValue], size = [n[@"font_size"] doubleValue];
  CGColorRef color = ink(n[@"color"], 1);
  CGContextSaveGState(c);
  CGContextSetStrokeColorWithColor(c, color);
  CGContextSetFillColorWithColor(c, color);
  CGContextSetLineWidth(c, width);
  CGContextSetLineCap(c, kCGLineCapRound);
  CGContextSetLineJoin(c, kCGLineJoinRound);
  CGRect box = CGRectMake(at(r, 0), at(r, 1), at(r, 2) - at(r, 0), at(r, 3) - at(r, 1));
  if ([kind isEqual:@"highlight"] || [kind isEqual:@"comment"]) {
    CGContextSetBlendMode(c, kCGBlendModeMultiply);
    for (NSArray *q in quads) {
      if (q.count < 8) continue;
      CGContextMoveToPoint(c, at(q, 0), at(q, 1));
      CGContextAddLineToPoint(c, at(q, 2), at(q, 3));
      CGContextAddLineToPoint(c, at(q, 6), at(q, 7));
      CGContextAddLineToPoint(c, at(q, 4), at(q, 5));
      CGContextClosePath(c);
      CGContextFillPath(c);
    }
  } else if ([kind isEqual:@"underline"] || [kind isEqual:@"strikeout"]) {
    double up = [kind isEqual:@"underline"] ? 0.08 : 0.45;
    for (NSArray *q in quads) {
      if (q.count < 8) continue;
      double tall = fabs(at(q, 1) - at(q, 5));
      CGContextSetLineWidth(c, MAX(0.8, tall * 0.07));
      CGContextSetLineCap(c, kCGLineCapButt);
      CGContextMoveToPoint(c, at(q, 4) + (at(q, 0) - at(q, 4)) * up, at(q, 5) + (at(q, 1) - at(q, 5)) * up);
      CGContextAddLineToPoint(c, at(q, 6) + (at(q, 2) - at(q, 6)) * up, at(q, 7) + (at(q, 3) - at(q, 7)) * up);
      CGContextStrokePath(c);
    }
  } else if ([kind isEqual:@"ink"]) {
    for (NSArray *s in strokes) trace(c, s);
    CGContextStrokePath(c);
  } else if ([kind isEqual:@"rectangle"]) {
    CGContextSetLineJoin(c, kCGLineJoinMiter);
    CGContextStrokeRect(c, CGRectInset(box, width / 2, width / 2));
  } else if ([kind isEqual:@"ellipse"]) {
    CGContextStrokeEllipseInRect(c, CGRectInset(box, width / 2, width / 2));
  } else if ([kind isEqual:@"arrow"] && strokes.count && [strokes[0] count] >= 4) {
    NSArray *s = strokes[0];
    double x0 = at(s, 0), y0 = at(s, 1), x1 = at(s, 2), y1 = at(s, 3), len = MAX(hypot(x1 - x0, y1 - y0), 0.01);
    double head = MIN(6 + width * 3, len), ux = (x1 - x0) / len * head, uy = (y1 - y0) / len * head;
    CGPoint line[] = {{x0, y0}, {x1, y1}, {x1 - ux * 0.866 + uy * 0.5, y1 - uy * 0.866 - ux * 0.5}, {x1, y1}, {x1, y1}, {x1 - ux * 0.866 - uy * 0.5, y1 - uy * 0.866 + ux * 0.5}};
    CGContextStrokeLineSegments(c, line, 6);
  } else if ([kind isEqual:@"text"]) {
    NSMutableParagraphStyle *para = [NSMutableParagraphStyle new];
    para.minimumLineHeight = para.maximumLineHeight = size * 1.2;
    NSDictionary *look = @{(id)kCTFontAttributeName: [NSFont fontWithName:@"Helvetica" size:size] ?: [NSFont systemFontOfSize:size],
                           (id)kCTForegroundColorAttributeName: (__bridge id)color, NSParagraphStyleAttributeName: para};
    NSAttributedString *t = [[NSAttributedString alloc] initWithString:n[@"content"] ?: @"" attributes:look];
    CTFramesetterRef setter = CTFramesetterCreateWithAttributedString((CFAttributedStringRef)t);
    // Text longer than its box runs on below it rather than disappearing.
    CGPathRef path = CGPathCreateWithRect(CGRectMake(box.origin.x, box.origin.y - 4000, MAX(box.size.width, 1), box.size.height + 4000), NULL);
    CTFrameRef frame = CTFramesetterCreateFrame(setter, CFRangeMake(0, 0), path, NULL);
    CGContextSetTextMatrix(c, CGAffineTransformIdentity);
    CTFrameDraw(frame, c);
    CFRelease(frame); CGPathRelease(path); CFRelease(setter);
  } else if ([kind isEqual:@"note"]) {
    CGContextFillRect(c, box);
    CGContextSetRGBStrokeColor(c, 0.1, 0.1, 0.1, 1);
    CGContextSetLineWidth(c, 1);
    CGContextStrokeRect(c, CGRectInset(box, 0.5, 0.5));
    for (int k = 0; k < 3; k++) {
      double y = box.origin.y + box.size.height * (0.3 + 0.2 * k);
      CGContextMoveToPoint(c, box.origin.x + box.size.width * 0.2, y);
      CGContextAddLineToPoint(c, CGRectGetMaxX(box) - box.size.width * 0.2, y);
    }
    CGContextStrokePath(c);
  }
  CGContextRestoreGState(c);
  CGColorRelease(color);
}

// Draws the part of page i that starts `x` points from its left edge into w by t BGRA pixels, at
// `scale` pixels a point, with the notes in `json` on top. `turn` is extra clockwise rotation.
uint32_t pm_render(uint64_t h, uint64_t i, uint32_t turn, double scale, double x, uint64_t w, uint64_t t, uint32_t dim,
                   const uint8_t *json, size_t jlen, uint8_t *out, size_t len) {
  @autoreleasepool {
    PDFPage *p = page(h, i);
    if (!p || !w || !t || w > 16384 || t > 16384 || len < w * t * 4) return 0;
    CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef c = CGBitmapContextCreate(out, w, t, 8, w * 4, cs, kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Little);
    CGColorSpaceRelease(cs);
    if (!c) return 0;
    CGRect all = CGRectMake(0, 0, w, t);
    CGContextSetRGBFillColor(c, 1, 1, 1, 1);
    CGContextFillRect(c, all);
    CGContextScaleCTM(c, scale, scale);
    CGContextTranslateCTM(c, -x, 0);
    CGContextSaveGState(c);
    NSInteger was = p.rotation;
    if (turn) p.rotation = was + turn;
    [p drawWithBox:kPDFDisplayBoxCropBox toContext:c];
    if (turn) p.rotation = was;
    CGContextRestoreGState(c);
    NSArray *notes = jlen ? [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytesNoCopy:(void *)json length:jlen freeWhenDone:NO] options:0 error:nil] : nil;
    if ([notes isKindOfClass:NSArray.class] && notes.count) {
      NSRect b = [p boundsForBox:kPDFDisplayBoxCropBox];
      double bw = b.size.width, bh = b.size.height;
      switch (((p.rotation % 360) + 360) % 360) {
        case 90: CGContextConcatCTM(c, CGAffineTransformMake(0, -1, 1, 0, 0, bw)); break;
        case 180: CGContextConcatCTM(c, CGAffineTransformMake(-1, 0, 0, -1, bw, bh)); break;
        case 270: CGContextConcatCTM(c, CGAffineTransformMake(0, 1, -1, 0, bh, 0)); break;
      }
      CGContextTranslateCTM(c, -b.origin.x, -b.origin.y);
      for (NSDictionary *n in notes) if ([n isKindOfClass:NSDictionary.class]) draw_note(c, n);
    }
    CGContextFlush(c);
    CGContextRelease(c);
    if (dim) for (size_t k = 0; k < w * t * 4; k++) if (k % 4 != 3) out[k] = out[k] * 3 / 4;
    return 1;
  }
}

#pragma mark Text

static void add_box(NSMutableString *s, char mark, NSRect r) {
  if (r.size.width > 0.1 && r.size.height > 0.1)
    [s appendFormat:@"%c %.3f %.3f %.3f %.3f\n", mark, r.origin.x, r.origin.y, NSMaxX(r), NSMaxY(r)];
}

// What is selected between two points in PDF space (mode 0), or the word (1) or line (2) at the first.
// A `q left bottom right top` row for each line, then `t` and the text.
uint64_t pm_select(uint64_t h, uint64_t i, double x0, double y0, double x1, double y1, uint32_t mode, uint8_t *out, size_t cap) {
  @autoreleasepool {
    PDFPage *p = page(h, i);
    if (!p) return 0;
    PDFSelection *sel = mode == 1 ? [p selectionForWordAtPoint:NSMakePoint(x0, y0)]
                      : mode == 2 ? [p selectionForLineAtPoint:NSMakePoint(x0, y0)]
                                  : [p selectionFromPoint:NSMakePoint(x0, y0) toPoint:NSMakePoint(x1, y1)];
    if (!sel.string.length) return 0;
    NSMutableString *s = [NSMutableString string];
    for (PDFSelection *line in sel.selectionsByLine) add_box(s, 'q', [line boundsForPage:p]);
    if (!s.length) return 0;
    [s appendFormat:@"t\n%@", sel.string];
    return give(s, out, cap);
  }
}

// Matches on one page: `m` starts a match, `c` continues it on the next line.
uint64_t pm_find(uint64_t h, uint64_t i, const uint8_t *q, size_t qn, uint8_t *out, size_t cap) {
  @autoreleasepool {
    PDFPage *p = page(h, i);
    NSString *text = p.string, *what = str(q, qn);
    if (!text.length || !what.length) return 0;
    NSMutableString *s = [NSMutableString string];
    NSRange rest = NSMakeRange(0, text.length);
    for (int count = 0; count < 500; count++) {
      NSRange hit = [text rangeOfString:what options:NSCaseInsensitiveSearch | NSDiacriticInsensitiveSearch range:rest];
      if (hit.location == NSNotFound) break;
      char mark = 'm';
      for (PDFSelection *line in [p selectionForRange:hit].selectionsByLine) {
        NSUInteger before = s.length;
        add_box(s, mark, [line boundsForPage:p]);
        if (s.length > before) mark = 'c';
      }
      rest = NSMakeRange(NSMaxRange(hit), text.length - NSMaxRange(hit));
    }
    return give(s, out, cap);
  }
}

static NSUInteger target(PDFDocument *d, PDFDestination *to) { return to.page ? [d indexForPage:to.page] : NSNotFound; }

static void walk(PDFDocument *d, PDFOutline *o, int depth, NSMutableString *s) {
  if (depth > 12) return;
  for (NSUInteger k = 0; k < o.numberOfChildren && s.length < 4000000; k++) {
    PDFOutline *item = [o childAtIndex:k];
    PDFDestination *to = item.destination ?: ([item.action isKindOfClass:PDFActionGoTo.class] ? ((PDFActionGoTo *)item.action).destination : nil);
    NSUInteger at = target(d, to);
    NSString *label = [[item.label ?: @"" componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet] componentsJoinedByString:@" "];
    [s appendFormat:@"%d\t%ld\t%@\n", depth, at == NSNotFound ? -1L : (long)at, label];
    walk(d, item, depth + 1, s);
  }
}

// One row for each bookmark: depth, page from 0 or -1, title.
uint64_t pm_outline(uint64_t h, uint8_t *out, size_t cap) {
  @autoreleasepool {
    if (!h) return 0;
    NSMutableString *s = [NSMutableString string];
    walk(doc(h), doc(h).outlineRoot, 0, s);
    return give(s, out, cap);
  }
}

static BOOL is_link(PDFAnnotation *a) { return [a.type isEqual:@"Link"]; }

static NSString *link_goal(PDFDocument *d, PDFAnnotation *a) {
  PDFDestination *to = a.destination ?: ([a.action isKindOfClass:PDFActionGoTo.class] ? ((PDFActionGoTo *)a.action).destination : nil);
  NSUInteger at = target(d, to);
  if (at != NSNotFound) return [NSString stringWithFormat:@"p%lu", (unsigned long)at];
  NSURL *url = a.URL ?: ([a.action isKindOfClass:PDFActionURL.class] ? ((PDFActionURL *)a.action).URL : nil);
  return url ? [@"u" stringByAppendingString:url.absoluteString] : @"";
}

// Where a link at this point goes: `p` and a page from 0, or `u` and an address.
uint64_t pm_link(uint64_t h, uint64_t i, double x, double y, uint8_t *out, size_t cap) {
  @autoreleasepool {
    PDFAnnotation *a = [page(h, i) annotationAtPoint:NSMakePoint(x, y)];
    return a && is_link(a) ? give(link_goal(doc(h), a), out, cap) : 0;
  }
}

#pragma mark Checking and building

static NSString *notes_of(PDFDocument *d, PDFPage *p, BOOL links) {
  NSMutableArray *all = [NSMutableArray array];
  for (PDFAnnotation *a in p.annotations)
    if (is_link(a) == links) [all addObject:[NSString stringWithFormat:@"%@ %@ %@", a.type, NSStringFromRect(a.bounds), links ? link_goal(d, a) : a.contents ?: @""]];
  return [all componentsJoinedByString:@"\n"];
}

static NSData *picture(uint64_t h, uint64_t i, double wide) {
  PDFPage *p = page(h, i);
  NSRect b = [p boundsForBox:kPDFDisplayBoxCropBox];
  BOOL turned = p.rotation % 180 != 0;
  double w = turned ? b.size.height : b.size.width, t = turned ? b.size.width : b.size.height, scale = wide / MAX(w, 1);
  uint64_t pw = wide, pt = MIN(MAX(1, ceil(t * scale)), 8000);
  NSMutableData *d = [NSMutableData dataWithLength:pw * pt * 4];
  return pm_render(h, i, 0, scale, 0, pw, pt, 0, NULL, 0, d.mutableBytes, d.length) ? d : nil;
}

// What differs on page i of two documents: 1 size, 2 text, 4 links, 8 annotations, 16 appearance.
uint32_t pm_compare(uint64_t ha, uint64_t hb, uint64_t i) {
  @autoreleasepool {
    PDFPage *a = page(ha, i), *b = page(hb, i);
    if (!a || !b) return 31;
    uint32_t bad = 0;
    if (!NSEqualRects([a boundsForBox:kPDFDisplayBoxCropBox], [b boundsForBox:kPDFDisplayBoxCropBox]) || a.rotation != b.rotation) bad |= 1;
    if (![a.string ?: @"" isEqual:b.string ?: @""]) bad |= 2;
    if (![notes_of(doc(ha), a, YES) isEqual:notes_of(doc(hb), b, YES)]) bad |= 4;
    if (![notes_of(doc(ha), a, NO) isEqual:notes_of(doc(hb), b, NO)]) bad |= 8;
    NSData *pa = picture(ha, i, 240), *pb = picture(hb, i, 240);
    if (!pa || ![pa isEqual:pb]) bad |= 16;
    return bad;
  }
}

// The fallback for files the engine cannot take. `plan` has a row for each page: file, page from 0
// and turn, split by tabs. Bookmarks do not survive this.
uint32_t pm_assemble(const uint8_t *plan, size_t n, const uint8_t *to, size_t tn) {
  @autoreleasepool {
    PDFDocument *made = [PDFDocument new];
    NSMutableDictionary<NSString *, PDFDocument *> *files = [NSMutableDictionary dictionary];
    for (NSString *row in [str(plan, n) componentsSeparatedByString:@"\n"]) {
      if (!row.length) continue;
      NSArray<NSString *> *part = [row componentsSeparatedByString:@"\t"];
      if (part.count != 3) return 0;
      PDFDocument *d = files[part[0]] ?: [[PDFDocument alloc] initWithURL:[NSURL fileURLWithPath:part[0]]];
      if (!d || d.isLocked) return 0;
      files[part[0]] = d;
      PDFPage *p = [[d pageAtIndex:part[1].integerValue] copy];
      if (!p) return 0;
      p.rotation = (p.rotation + part[2].integerValue) % 360;
      [made insertPage:p atIndex:made.pageCount];
    }
    return made.pageCount && [made writeToFile:str(to, tn)];
  }
}

#pragma mark The Mac around the window

// Makes a font file usable by its family name in this process.
uint32_t pm_font(const uint8_t *path, size_t n) {
  @autoreleasepool { return CTFontManagerRegisterFontsForURL((CFURLRef)[NSURL fileURLWithPath:str(path, n)], kCTFontManagerScopeProcess, NULL); }
}

// The folder of the app's bundled files, or nothing when it runs as a bare program.
uint64_t pm_resources(uint8_t *out, size_t cap) {
  @autoreleasepool { return [NSBundle.mainBundle.bundlePath hasSuffix:@".app"] ? give(NSBundle.mainBundle.resourcePath, out, cap) : 0; }
}

uint32_t pm_copy(const uint8_t *text, size_t n) {
  @autoreleasepool {
    [NSPasteboard.generalPasteboard clearContents];
    return [NSPasteboard.generalPasteboard setString:str(text, n) forType:NSPasteboardTypeString];
  }
}

uint32_t pm_dark(void) {
  @autoreleasepool { return [[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]] isEqual:NSAppearanceNameDarkAqua]; }
}

static NSMutableArray<NSString *> *g_inbox;
static int g_pipe[2] = {-1, -1};

static void arrive(NSArray<NSURL *> *urls) {
  for (NSURL *u in urls) if (u.isFileURL) [g_inbox addObject:u.path];
  if (g_inbox.count) (void)!write(g_pipe[1], "x", 1);
}

static void app_open(id self, SEL _cmd, NSApplication *app, NSArray<NSURL *> *urls) { arrive(urls); }

static NSArray<NSURL *> *dropped(id<NSDraggingInfo> info) {
  return [info.draggingPasteboard readObjectsForClasses:@[NSURL.class] options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES, NSPasteboardURLReadingContentsConformToTypesKey: @[@"com.adobe.pdf"]}];
}
static NSDragOperation drag_over(id self, SEL _cmd, id<NSDraggingInfo> info) { return dropped(info).count ? NSDragOperationCopy : NSDragOperationNone; }
static BOOL drag_drop(id self, SEL _cmd, id<NSDraggingInfo> info) {
  NSArray *urls = dropped(info);
  arrive(urls);
  return urls.count > 0;
}

// Starts listening for files opened from Finder. Returns a descriptor that turns readable when some arrive.
int32_t pm_inbox_open(void) {
  @autoreleasepool {
    if (g_pipe[0] >= 0) return g_pipe[0];
    g_inbox = [NSMutableArray array];
    if (pipe(g_pipe) != 0) return -1;
    Class app = objc_getClass("UiAppDelegate");
    if (app) class_addMethod(app, @selector(application:openURLs:), (IMP)app_open, "v@:@@");
    return g_pipe[0];
  }
}

// Lets PDFs be dropped on every window that is open now. Safe to call again.
void pm_accept_drops(void) {
  @autoreleasepool {
    for (NSWindow *w in NSApp.windows) {
      NSView *v = w.contentView;
      if (!v || [v.registeredDraggedTypes containsObject:NSPasteboardTypeFileURL]) continue;
      class_addMethod(v.class, @selector(draggingEntered:), (IMP)drag_over, "Q@:@");
      class_addMethod(v.class, @selector(draggingUpdated:), (IMP)drag_over, "Q@:@");
      class_addMethod(v.class, @selector(performDragOperation:), (IMP)drag_drop, "B@:@");
      [v registerForDraggedTypes:@[NSPasteboardTypeFileURL]];
    }
  }
}

// The files that arrived, a path in each row, and forgets them.
uint64_t pm_inbox(uint8_t *out, size_t cap) {
  @autoreleasepool {
    NSString *all = [g_inbox componentsJoinedByString:@"\n"] ?: @"";
    NSUInteger need = [all lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    if (need > cap) return need;
    if (g_inbox.count) { char junk[1]; (void)!read(g_pipe[0], junk, 1); }
    [g_inbox removeAllObjects];
    return give(all, out, cap);
  }
}

// Test only: pretends a file was dropped.
void pm_pretend_drop(const uint8_t *path, size_t n) { @autoreleasepool { arrive(@[[NSURL fileURLWithPath:str(path, n)]]); } }

// Test only: writes a BGRA frame as a PNG.
uint32_t pm_save_png(const uint8_t *path, size_t plen, const uint8_t *px, size_t len, uint64_t w, uint64_t h) {
  @autoreleasepool {
    if (len < w * h * 4) return 0;
    CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef c = CGBitmapContextCreate((void *)px, w, h, 8, w * 4, cs, kCGImageAlphaNoneSkipFirst | kCGBitmapByteOrder32Little);
    CGImageRef img = c ? CGBitmapContextCreateImage(c) : NULL;
    NSData *d = img ? [[[NSBitmapImageRep alloc] initWithCGImage:img] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] : nil;
    BOOL ok = d && [d writeToFile:str(path, plen) atomically:YES];
    if (img) CGImageRelease(img);
    if (c) CGContextRelease(c);
    CGColorSpaceRelease(cs);
    return ok;
  }
}
