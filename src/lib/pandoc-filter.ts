// Lists the data URI of every distinct image, one per line
export const IMAGE_LIST_FILE = 'images.txt';

// Without figures, pandoc prints no image description as a caption. The preview
// and the DOCX export do not show descriptions either.
export const PANDOC_FORMAT = 'markdown-implicit_figures';

// Pandoc Lua filter that reduces a document to self-contained content before
// it reaches the PDF engine: no raw markup, no metadata, no external resources.
// Images are moved to IMAGE_LIST_FILE and referenced as "image-<line number>".
export const SELF_CONTAINED_FILTER = `
local function strip_attributes(el)
  el.attributes = {}
  return el
end

local function is_dimension(value)
  return value ~= nil and value:match('^[%d.]+%a*%%?$') ~= nil
end

local image_numbers, image_count, image_list = {}, 0, nil

local function image_number(src)
  if not image_numbers[src] then
    image_list = image_list or assert(io.open('${IMAGE_LIST_FILE}', 'w'))
    image_list:write((src:gsub('%s', '')), '\\n')
    image_count = image_count + 1
    image_numbers[src] = image_count
  end
  return image_numbers[src]
end

function Meta()
  return pandoc.Meta({})
end

function RawInline(el)
  if el.text:lower():match('^<br%s*/?>$') then
    return pandoc.LineBreak()
  end
  return {}
end

function RawBlock()
  return {}
end

function Image(el)
  if not el.src:lower():match('^data:image/') then
    return el.caption
  end
  el.src = 'image-' .. image_number(el.src)
  local width, height = el.attributes.width, el.attributes.height
  el.attributes = {
    width = is_dimension(width) and width or nil,
    height = is_dimension(height) and height or nil,
  }
  return el
end

-- About as many characters fit side by side in a table, with cell padding. This
-- depends on the letters and the font, so it is a low estimate.
local LINE_LENGTH, CELL_PADDING = 90, 4

-- Table columns are at least as wide as their longest word
local function fits_page(el)
  local rows = { table.unpack(el.head.rows) }
  for _, body in ipairs(el.bodies) do
    for _, row in ipairs(body.body) do table.insert(rows, row) end
  end
  local widths, total = {}, 0
  for _, row in ipairs(rows) do
    for column, cell in ipairs(row.cells) do
      local function measure(word)
        widths[column] = math.max(widths[column] or 0, utf8.len(word.text))
      end
      pandoc.walk_block(pandoc.Div(cell.contents), { Str = measure, Code = measure })
    end
  end
  for _, width in pairs(widths) do total = total + width + CELL_PADDING end
  return total <= LINE_LENGTH
end

-- Every part takes memory, so parts have at least 10 characters. An accent, which
-- starts with one of these two bytes, stays with its letter.
local function add_line_breaks(el)
  if utf8.len(el.text) <= 40 then return nil end
  local inlines, part, length = {}, '', 0
  for char in el.text:gmatch(utf8.charpattern) do
    local can_break = length >= 40 or length >= 10 and part:match('[/?&=._-]$')
    if can_break and not char:match('^[\\xCC\\xCD]') then
      table.insert(inlines, pandoc.Str(part))
      table.insert(inlines, pandoc.RawInline('html', '<wbr>'))
      part, length = '', 0
    end
    part, length = part .. char, length + 1
  end
  table.insert(inlines, pandoc.Str(part))
  return inlines
end

-- A table that is too wide makes the PDF engine shrink the whole document, so
-- long words such as addresses can break there. Shorter words never do.
function Table(el)
  strip_attributes(el)
  return fits_page(el) and el or pandoc.walk_block(el, { Str = add_line_breaks })
end

function Link(el)
  local target = el.target:lower()
  if target:match('^https?://') or target:match('^mailto:') or target:match('^#') then
    return strip_attributes(el)
  end
  return el.content
end

Code = strip_attributes
CodeBlock = strip_attributes
Div = strip_attributes
Header = strip_attributes
Span = strip_attributes
`;
