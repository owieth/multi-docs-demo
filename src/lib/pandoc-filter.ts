// Lists the data URI of every distinct image, one per line
export const IMAGE_LIST_FILE = 'images.txt';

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

function Figure(el)
  local has_image = false
  pandoc.walk_block(el, { Image = function() has_image = true end })
  if not has_image then
    return el.content:map(function(block)
      return block.t == 'Plain' and pandoc.Para(block.content) or block
    end)
  end
  return strip_attributes(el)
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
Table = strip_attributes
`;
